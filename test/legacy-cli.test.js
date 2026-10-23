import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { composeAgentsInstructions } from '../src/agents-instructions.js';
import { legacyAgentsContent } from '../src/legacy-agents-content.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');
const bundledContent = path.join(repositoryRoot, 'agents-content');
const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
const composedInstructions = composeAgentsInstructions(bundledContent).content.trimEnd();
const agentsBlock = `<!-- skillshop agents: begin v${packageJson.version} -->\n${composedInstructions}\n<!-- skillshop agents: end -->`;

function createRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-test-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  return root;
}

function run(root, args, extraEnv = {}) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home'),
      ...extraEnv
    }
  });
}

function readLock(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.skillshop-lock'), 'utf8'));
}

function readRegistry(directory) {
  return JSON.parse(fs.readFileSync(path.join(directory, 'repositories.json'), 'utf8'));
}

function readConfig(directory) {
  return JSON.parse(fs.readFileSync(path.join(directory, 'config.json'), 'utf8'));
}

function runInteractive(root, args, input, extraEnv = {}) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd: root,
    encoding: 'utf8',
    input,
    env: {
      ...process.env,
      SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home'),
      ...extraEnv
    }
  });
}

test('init prompts once for agents and points to the reconfiguration command', () => {
  const root = createRepository();
  const configDirectory = path.join(root, '.git', 'skillshop-test-home');
  try {
    const first = runInteractive(root, ['init'], '1, 2, 4\n');

    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Which agents do you use\?/);
    assert.match(first.stdout, /skillshop config agents/);
    assert.deepEqual(readConfig(configDirectory), {
      configVersion: 1,
      agents: ['copilot', 'claude', 'opencode']
    });

    const second = runInteractive(root, ['init'], '');
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /Enter numbers/);
    assert.match(second.stdout, /Agents already configured: Copilot, Claude, OpenCode/);
    assert.match(second.stdout, /skillshop config agents/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('init reports a useful error when agent selection receives EOF', () => {
  const root = createRepository();
  try {
    const result = runInteractive(root, ['init'], '');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /skillshop: agent selection requires an answer/);
    assert.doesNotMatch(result.stderr, /unsettled top-level await/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('config agents replaces the saved multi-selection', () => {
  const root = createRepository();
  const configDirectory = path.join(root, '.git', 'skillshop-test-home');
  try {
    assert.equal(runInteractive(root, ['init'], '1\n').status, 0);
    run(root, ['changelog']);
    assert.ok(fs.existsSync(path.join(root, '.github', 'skills', 'changelog', 'SKILL.md')));

    const changed = runInteractive(root, ['config', 'agents'], '3,4,5\n');

    assert.equal(changed.status, 0, changed.stderr);
    assert.match(changed.stdout, /Configured agents: Codex, OpenCode, Others/);
    assert.deepEqual(readConfig(configDirectory).agents, ['codex', 'opencode', 'others']);

    run(root, ['update']);
    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md')));
    assert.ok(!fs.existsSync(path.join(root, '.github', 'skills', 'changelog')));
    assert.deepEqual(readLock(root).skills.changelog.paths, ['.agents/skills/changelog']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('configured agents install into every distinct local and global path', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const configDirectory = path.join(fakeHome, '.skillshop');
  const env = { HOME: fakeHome, SKILLZ_HOME: configDirectory };
  try {
    assert.equal(runInteractive(root, ['init'], '1,2,3,4\n', env).status, 0);
    run(root, ['one-shot'], env);

    for (const directory of ['.github', '.claude', '.agents']) {
      assert.ok(fs.existsSync(path.join(root, directory, 'skills', 'one-shot', 'SKILL.md')));
      assert.ok(fs.existsSync(path.join(root, directory, 'skills', 'skillshop', 'SKILL.md')));
    }
    assert.deepEqual(readLock(root).skills['one-shot'].paths, [
      '.agents/skills/one-shot',
      '.claude/skills/one-shot',
      '.github/skills/one-shot'
    ]);

    run(root, ['one-shot', '--global'], env);
    for (const directory of ['.copilot', '.claude', '.agents']) {
      assert.ok(fs.existsSync(path.join(fakeHome, directory, 'skills', 'one-shot', 'SKILL.md')));
    }

    run(root, ['uninstall', 'one-shot', '--global'], env);
    for (const directory of ['.copilot', '.claude', '.agents']) {
      assert.ok(!fs.existsSync(path.join(fakeHome, directory, 'skills', 'one-shot')));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('plain local bundled guidance and global agents remain supported', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const defaultHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const env = { HOME: fakeHome };
  const localTarget = path.join(root, 'AGENTS.md');
  const codexTarget = path.join(fakeHome, '.agents', 'AGENTS.md');
  const copilotTarget = path.join(fakeHome, '.copilot', 'copilot-instructions.md');
  try {
    fs.writeFileSync(localTarget, 'local instructions\n');
    fs.mkdirSync(path.dirname(codexTarget), { recursive: true });
    fs.writeFileSync(codexTarget, 'codex instructions\n');

    const firstRun = run(root, ['agents'], env);
    assert.match(firstRun, /Installed agents instructions at/);
    const rerun = run(root, ['agents'], env);
    assert.match(rerun, /already installed/);
    run(root, ['agents', '--global'], env);
    run(root, ['agents', '--global'], { HOME: defaultHome });

    assert.equal(fs.readFileSync(localTarget, 'utf8'), `local instructions\n\n${agentsBlock}\n`);
    assert.equal(fs.readFileSync(codexTarget, 'utf8'), `codex instructions\n\n${agentsBlock}\n`);
    assert.equal(fs.readFileSync(copilotTarget, 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(fakeHome, '.codex', 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(defaultHome, '.agents', 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(defaultHome, '.codex', 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(defaultHome, '.copilot', 'copilot-instructions.md'), 'utf8'), `${agentsBlock}\n`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
    fs.rmSync(defaultHome, { recursive: true, force: true });
  }
});

test('refreshes stale managed agents instructions in place', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    const target = path.join(fakeHome, '.agents', 'AGENTS.md');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      'before\n\n<!-- skillshop agents: begin v0.0.1 -->\nstale guidance\n<!-- skillshop agents: end -->\n\nafter\n'
    );

    const output = run(root, ['agents', '--global'], { HOME: fakeHome });
    assert.match(output, /Refreshed agents instructions at/);
    assert.equal(
      fs.readFileSync(target, 'utf8'),
      `before\n\n${agentsBlock}\n\nafter\n`
    );  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('migrates a legacy marker installation into the managed block', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    const target = path.join(fakeHome, '.agents', 'AGENTS.md');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`);

    run(root, ['agents', '--global'], { HOME: fakeHome });
    const migrated = fs.readFileSync(target, 'utf8');
    assert.equal(migrated, `user\n\n${agentsBlock}\n`);
    assert.doesNotMatch(migrated, /AGENTS\.md@/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('migrates repeated legacy installations and preserves surrounding user content', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    const target = path.join(fakeHome, '.agents', 'AGENTS.md');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.2.0 -->\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n\ntail\n`
    );

    run(root, ['agents', '--global'], { HOME: fakeHome });
    assert.equal(
      fs.readFileSync(target, 'utf8'),
      `user\n\n${agentsBlock}\n\ntail\n`
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('refuses to migrate edited legacy guidance and leaves the file untouched', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    const target = path.join(fakeHome, '.agents', 'AGENTS.md');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const edited = legacyAgentsContent.replace('- Brevity must not hide', '- Edited line');
    const original = `user\n\n${edited}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`;
    fs.writeFileSync(target, original);

    const result = runInteractive(root, ['agents', '--global'], '', { HOME: fakeHome });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unrecognized legacy skillz agents marker/);
    assert.equal(fs.readFileSync(target, 'utf8'), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('agents validates every global target before writing any of them', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    const codexTarget = path.join(fakeHome, '.agents', 'AGENTS.md');
    const copilotTarget = path.join(fakeHome, '.copilot', 'copilot-instructions.md');
    fs.mkdirSync(path.dirname(codexTarget), { recursive: true });
    fs.mkdirSync(path.dirname(copilotTarget), { recursive: true });
    fs.writeFileSync(codexTarget, 'codex instructions\n');
    fs.writeFileSync(copilotTarget, 'broken\n\n<!-- skillshop agents: begin v0.0.1 -->\nno end marker\n');

    const result = runInteractive(root, ['agents', '--global'], '', { HOME: fakeHome });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /markers are malformed/);
    assert.equal(fs.readFileSync(codexTarget, 'utf8'), 'codex instructions\n');
    assert.equal(fs.readFileSync(copilotTarget, 'utf8'), 'broken\n\n<!-- skillshop agents: begin v0.0.1 -->\nno end marker\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('creates missing local AGENTS.md at the repository root without touching its parent', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-parent-'));
  const root = path.join(parent, 'project');
  fs.mkdirSync(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  const parentInstructions = path.join(parent, 'AGENTS.md');
  fs.writeFileSync(parentInstructions, 'parent instructions\n');
  try {
    const output = run(root, ['agents']);

    assert.match(output, /Installed agents instructions at/);
    assert.equal(fs.readFileSync(parentInstructions, 'utf8'), 'parent instructions\n');
    assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('outside Git uses the current directory boundary and builds sibling fragments there', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-agents-'));
  const nested = path.join(root, 'nested');
  fs.mkdirSync(nested);
  fs.writeFileSync(path.join(root, 'AGENTS.md'), 'user instructions\n');
  try {
    fs.writeFileSync(path.join(nested, '020_second.block.md'), 'second\n');
    fs.writeFileSync(path.join(nested, '010_first.block.md'), 'first\n');
    run(nested, ['agents']);
    const target = path.join(nested, 'AGENTS.md');
    assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), 'user instructions\n');
    const first = fs.readFileSync(target, 'utf8');
    assert.equal(first, `${agentsBlock}\n\n<!-- skillshop fragments: begin -->\nfirst\n\nsecond\n<!-- skillshop fragments: end -->\n`);
    run(nested, ['agents']);
    assert.equal(fs.readFileSync(target, 'utf8'), first);
    fs.writeFileSync(path.join(nested, '010_first.block.md'), 'changed\n');
    run(nested, ['agents']);
    assert.match(fs.readFileSync(target, 'utf8'), /<!-- skillshop fragments: begin -->\nchanged\n\nsecond\n<!-- skillshop fragments: end -->/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('nested repositories and descendant invocations stay within the nearest repository', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-nested-'));
  const outer = path.join(parent, 'outer');
  const nested = path.join(outer, 'nested');
  const descendant = path.join(nested, 'src');
  fs.mkdirSync(descendant, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: outer });
  execFileSync('git', ['init', '-q'], { cwd: nested });
  fs.writeFileSync(path.join(outer, 'AGENTS.md'), 'outer instructions\n');
  try {
    run(descendant, ['agents']);
    assert.equal(fs.readFileSync(path.join(outer, 'AGENTS.md'), 'utf8'), 'outer instructions\n');
    assert.equal(fs.readFileSync(path.join(nested, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);

    const nearer = path.join(descendant, 'AGENTS.md');
    fs.writeFileSync(nearer, 'nearer instructions\n');
    run(descendant, ['agents']);
    assert.equal(fs.readFileSync(nearer, 'utf8'), `nearer instructions\n\n${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(nested, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('worktree .git files bound local instructions to the worktree root', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-worktree-'));
  const repository = path.join(parent, 'repository');
  const worktree = path.join(parent, 'worktree');
  const descendant = path.join(worktree, 'src');
  fs.mkdirSync(repository);
  execFileSync('git', ['init', '-q'], { cwd: repository });
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'base'], { cwd: repository });
  fs.writeFileSync(path.join(repository, 'AGENTS.md'), 'main checkout instructions\n');
  execFileSync('git', ['worktree', 'add', '-b', 'skillshop-worktree-test', worktree], { cwd: repository, stdio: 'ignore' });
  fs.mkdirSync(descendant);
  try {
    assert.ok(fs.lstatSync(path.join(worktree, '.git')).isFile());
    run(descendant, ['agents']);
    assert.equal(fs.readFileSync(path.join(repository, 'AGENTS.md'), 'utf8'), 'main checkout instructions\n');
    assert.equal(fs.readFileSync(path.join(worktree, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('--project selects a local boundary from a descendant invocation', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-project-'));
  const project = path.join(parent, 'selected');
  const invocation = path.join(project, 'nested');
  fs.mkdirSync(invocation, { recursive: true });
  fs.writeFileSync(path.join(parent, 'AGENTS.md'), 'outside instructions\n');
  try {
    run(invocation, ['agents', '--project', '..']);
    assert.equal(fs.readFileSync(path.join(project, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(parent, 'AGENTS.md'), 'utf8'), 'outside instructions\n');
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('CLI help documents project instruction ownership, boundaries, and include syntax', () => {
  const root = createRepository();
  try {
    const help = run(root, ['--help']);
    assert.match(help, /skillshop agents init creates a neutral \.agents\/instructions\/AGENTS\.template\.md/);
    assert.match(help, /Plain skillshop agents keeps the bounded bundled behavior/);
    assert.match(help, /nearest Git\/worktree root, or the current directory outside Git/);
    assert.match(help, /--project selects another directory relative to the current working directory/);
    assert.match(help, /paths containing symlink components, including dangling links, are rejected/);
    assert.match(help, /\{\{ include "name\.block\.md" \}\}/);
    assert.match(help, /\{\{ blocks \}\} for unreferenced blocks/);
    assert.match(help, /skillshop library init \[directory\]/);
    assert.ok(help.includes('skillshop download @<owner>/<skill>'));
    assert.ok(help.includes('skillshop install @<owner>/<skill>'));
    assert.match(help, /skillshop sync/);
    assert.doesNotMatch(help, /skillshop export skill:/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('local instruction output and fragment sources cannot escape through symlinks', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-symlink-'));
  const root = path.join(parent, 'project');
  const outside = path.join(parent, 'outside');
  const outsideMissing = path.join(parent, 'outside-missing.md');
  fs.mkdirSync(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(outside, 'outside instructions\n');
  fs.symlinkSync(outside, path.join(root, 'AGENTS.md'));
  try {
    const result = spawnSync(process.execPath, [cliPath, 'agents'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /local agents instructions resolves outside the project/);
    assert.equal(fs.readFileSync(outside, 'utf8'), 'outside instructions\n');

    fs.unlinkSync(path.join(root, 'AGENTS.md'));
    const sourcePath = path.join(root, 'outside.block.md');
    fs.symlinkSync(outside, sourcePath);
    const sourceResult = spawnSync(process.execPath, [cliPath, 'agents'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(sourceResult.status, 1);
    assert.match(sourceResult.stderr, /local instruction source outside\.block\.md resolves outside the project/);
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')));
    assert.equal(fs.readFileSync(outside, 'utf8'), 'outside instructions\n');

    fs.unlinkSync(sourcePath);
    fs.symlinkSync(outsideMissing, path.join(root, 'AGENTS.md'));
    const danglingOutputResult = spawnSync(process.execPath, [cliPath, 'agents'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(danglingOutputResult.status, 1);
    assert.match(danglingOutputResult.stderr, /local agents instructions contains a symlink path component|project agents output contains a symlink path component/);
    assert.ok(!fs.existsSync(outsideMissing));

    fs.unlinkSync(path.join(root, 'AGENTS.md'));
    fs.symlinkSync(outsideMissing, sourcePath);
    const danglingSourceResult = spawnSync(process.execPath, [cliPath, 'agents'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(danglingSourceResult.status, 1);
    assert.match(danglingSourceResult.stderr, /local instruction source outside\.block\.md contains a symlink path component/);
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')));
    assert.ok(!fs.existsSync(outsideMissing));

    fs.unlinkSync(sourcePath);
    const outsideDirectory = path.join(parent, 'outside-directory');
    const linkedDirectory = path.join(root, 'linked-directory');
    fs.mkdirSync(outsideDirectory);
    fs.writeFileSync(path.join(outsideDirectory, 'AGENTS.md'), 'external directory instructions\n');
    fs.symlinkSync(outsideDirectory, linkedDirectory, 'dir');
    const linkedParentResult = spawnSync(process.execPath, [cliPath, 'agents', '--project', root], {
      cwd: linkedDirectory,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(linkedParentResult.status, 0, linkedParentResult.stderr);
    assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(outsideDirectory, 'AGENTS.md'), 'utf8'), 'external directory instructions\n');
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('project agents init preserves existing guidance and never overwrites initialized sources', () => {
  const root = createRepository();
  const outputPath = path.join(root, 'AGENTS.md');
  const templatePath = path.join(root, '.agents', 'instructions', 'AGENTS.template.md');
  const previousGuidance = `before\n\n${agentsBlock}\n\nafter\n`;
  try {
    fs.writeFileSync(outputPath, previousGuidance);
    const initialized = runInteractive(root, ['agents', 'init'], '');
    assert.equal(initialized.status, 0, initialized.stderr);
    const initialTemplate = fs.readFileSync(templatePath, 'utf8');
    assert.equal(initialTemplate, '# Project instructions\n\n{{ blocks }}\n');
    assert.doesNotMatch(initialTemplate, /skeptical, questioning|Baseline tone/);

    const firstOutput = fs.readFileSync(outputPath, 'utf8');
    assert.ok(firstOutput.startsWith(previousGuidance));
    assert.match(firstOutput, /<!-- skillshop project agents: begin v/);
    assert.match(firstOutput, /# Project instructions/);
    assert.match(firstOutput, /<!-- skillshop agents: begin v/);

    const ownedTemplate = '# Custom project template\n\n{{ blocks }}\n';
    fs.writeFileSync(templatePath, ownedTemplate);
    fs.writeFileSync(path.join(path.dirname(templatePath), 'policy.block.md'), 'Local project policy\n');
    const repeated = runInteractive(root, ['agents', 'init'], '');
    assert.equal(repeated.status, 0, repeated.stderr);
    assert.equal(fs.readFileSync(templatePath, 'utf8'), ownedTemplate);
    assert.match(fs.readFileSync(outputPath, 'utf8'), /# Custom project template\n\nLocal project policy/);
    assert.match(fs.readFileSync(outputPath, 'utf8'), /<!-- skillshop agents: begin v/);
    assert.match(fs.readFileSync(outputPath, 'utf8'), /before\n\n/);
    assert.match(fs.readFileSync(outputPath, 'utf8'), /\nafter\n/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('project render composes quoted and legacy includes literally and updates source edits/removals', () => {
  const root = createRepository();
  const sourceDirectory = path.join(root, '.agents', 'instructions');
  const templatePath = path.join(sourceDirectory, 'AGENTS.template.md');
  const outputPath = path.join(root, 'AGENTS.md');
  const template = [
    'Project header',
    '',
    '{{ include "first.block.md" }}',
    '{{ include \'second.block.md\' }}',
    '{{ fragments["third.block.md"] }}',
    "{{ fragments['fourth.block.md'] }}",
    '{{ blocks }}',
    ''
  ].join('\n');
  try {
    run(root, ['agents', 'init']);
    fs.writeFileSync(templatePath, template);
    fs.writeFileSync(path.join(sourceDirectory, 'first.block.md'), 'First source\n');
    fs.writeFileSync(path.join(sourceDirectory, 'second.block.md'), 'Second source\n');
    fs.writeFileSync(path.join(sourceDirectory, 'third.block.md'), 'Third source\n');
    fs.writeFileSync(path.join(sourceDirectory, 'fourth.block.md'), 'Literal {{ blocks }} {{ include "missing.block.md" }}\n');
    fs.writeFileSync(path.join(sourceDirectory, 'fifth.block.md'), 'Aggregate source\n');

    assert.match(run(root, ['agents']), /Refreshed project agents instructions/);
    const firstOutput = fs.readFileSync(outputPath, 'utf8');
    assert.match(firstOutput, /First source\nSecond source\nThird source\nLiteral \{\{ blocks \}\} \{\{ include "missing\.block\.md" \}\}\nAggregate source/);
    assert.doesNotMatch(firstOutput, /skeptical, questioning|Baseline tone/);
    assert.match(run(root, ['agents']), /already current/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), firstOutput);

    fs.writeFileSync(path.join(sourceDirectory, 'first.block.md'), 'Edited first source\n');
    assert.match(run(root, ['agents']), /Refreshed project agents instructions/);
    let editedOutput = fs.readFileSync(outputPath, 'utf8');
    assert.match(editedOutput, /Edited first source/);
    assert.doesNotMatch(editedOutput, /First source\n/);

    fs.rmSync(path.join(sourceDirectory, 'fifth.block.md'));
    run(root, ['agents']);
    editedOutput = fs.readFileSync(outputPath, 'utf8');
    assert.doesNotMatch(editedOutput, /Aggregate source/);
    assert.match(editedOutput, /Second source/);

    const beforeMissingInclude = editedOutput;
    fs.rmSync(path.join(sourceDirectory, 'second.block.md'));
    const missingInclude = runInteractive(root, ['agents'], '');
    assert.equal(missingInclude.status, 1);
    assert.match(missingInclude.stderr, /missing fragment: second\.block\.md/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), beforeMissingInclude);

    fs.writeFileSync(templatePath, template.replace("{{ include 'second.block.md' }}\n", ''));
    run(root, ['agents']);
    const removedOutput = fs.readFileSync(outputPath, 'utf8');
    assert.doesNotMatch(removedOutput, /Second source/);
    assert.match(removedOutput, /Edited first source/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('project agents check is read-only for current, stale, and missing output', () => {
  const root = createRepository();
  const outputPath = path.join(root, 'AGENTS.md');
  const sourceDirectory = path.join(root, '.agents', 'instructions');
  const templatePath = path.join(sourceDirectory, 'AGENTS.template.md');
  try {
    const uninitializedCheck = runInteractive(root, ['agents', '--check'], '');
    assert.equal(uninitializedCheck.status, 1);
    assert.ok(!fs.existsSync(path.join(root, '.agents')));
    assert.ok(!fs.existsSync(outputPath));

    run(root, ['agents', 'init']);
    const currentOutput = fs.readFileSync(outputPath, 'utf8');
    const currentCheck = runInteractive(root, ['agents', '--check'], '');
    assert.equal(currentCheck.status, 0, currentCheck.stderr);
    assert.match(currentCheck.stdout, /are current/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), currentOutput);

    fs.writeFileSync(templatePath, '# Changed source\n\n{{ blocks }}\n');
    const staleCheck = runInteractive(root, ['agents', '--check'], '');
    assert.equal(staleCheck.status, 1);
    assert.match(staleCheck.stderr, /are stale/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), currentOutput);

    fs.rmSync(outputPath);
    const missingCheck = runInteractive(root, ['agents', '--check'], '');
    assert.equal(missingCheck.status, 1);
    assert.match(missingCheck.stderr, /are missing/);
    assert.ok(!fs.existsSync(outputPath));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('plain agents does not fall back to bundled guidance after project initialization loses its template', () => {
  const root = createRepository();
  const sourceDirectory = path.join(root, '.agents', 'instructions');
  const templatePath = path.join(sourceDirectory, 'AGENTS.template.md');
  const outputPath = path.join(root, 'AGENTS.md');
  try {
    run(root, ['agents', 'init']);
    const initializedOutput = fs.readFileSync(outputPath, 'utf8');
    fs.rmSync(templatePath);

    const missingTemplate = runInteractive(root, ['agents'], '');
    assert.equal(missingTemplate.status, 1);
    assert.match(missingTemplate.stderr, /project instruction template is missing/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), initializedOutput);
    assert.doesNotMatch(fs.readFileSync(outputPath, 'utf8'), /### Baseline tone/);

    fs.rmSync(sourceDirectory, { recursive: true });
    const missingSource = runInteractive(root, ['agents'], '');
    assert.equal(missingSource.status, 1);
    assert.match(missingSource.stderr, /project instruction template is missing/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), initializedOutput);
    assert.doesNotMatch(fs.readFileSync(outputPath, 'utf8'), /### Baseline tone/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('invalid project templates fail before changing generated output', () => {
  const root = createRepository();
  const sourceDirectory = path.join(root, '.agents', 'instructions');
  const templatePath = path.join(sourceDirectory, 'AGENTS.template.md');
  const outputPath = path.join(root, 'AGENTS.md');
  try {
    run(root, ['agents', 'init']);
    fs.writeFileSync(path.join(sourceDirectory, 'valid.block.md'), 'Valid content\n');
    run(root, ['agents']);
    const previousOutput = fs.readFileSync(outputPath, 'utf8');

    fs.writeFileSync(templatePath, 'Invalid {{ expression }}\n');
    let result = runInteractive(root, ['agents'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /invalid fragment reference/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), previousOutput);

    fs.writeFileSync(templatePath, '{{ include "missing.block.md" }}\n');
    result = runInteractive(root, ['agents'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing fragment: missing\.block\.md/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), previousOutput);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('project instruction setup rejects live and dangling source/output symlinks', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-project-symlink-'));
  const root = path.join(parent, 'project');
  const outside = path.join(parent, 'outside');
  const outsideMissing = path.join(parent, 'outside-missing');
  fs.mkdirSync(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'AGENTS.template.md'), 'External template\n');
  try {
    fs.mkdirSync(path.join(root, '.agents'));
    fs.symlinkSync(outside, path.join(root, '.agents', 'instructions'), 'dir');
    let result = runInteractive(root, ['agents', 'init'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /project instruction source directory resolves outside the project/);
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')));
    assert.equal(fs.readFileSync(path.join(outside, 'AGENTS.template.md'), 'utf8'), 'External template\n');

    fs.unlinkSync(path.join(root, '.agents', 'instructions'));
    fs.symlinkSync(outsideMissing, path.join(root, '.agents', 'instructions'));
    result = runInteractive(root, ['agents', 'init'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /project instruction source directory contains a symlink path component/);
    assert.ok(!fs.existsSync(outsideMissing));
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')));

    fs.unlinkSync(path.join(root, '.agents', 'instructions'));
    fs.mkdirSync(path.join(root, '.agents', 'instructions'), { recursive: true });
    fs.symlinkSync(outsideMissing, path.join(root, 'AGENTS.md'));
    result = runInteractive(root, ['agents', 'init'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /project agents output contains a symlink path component/);
    assert.ok(!fs.existsSync(outsideMissing));
    assert.ok(!fs.existsSync(path.join(root, '.agents', 'instructions', 'AGENTS.template.md')));
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('project agents commands bypass legacy skill and registry reconciliation', () => {
  const root = createRepository();
  const skillshopHome = path.join(root, '.git', 'skillshop-test-home');
  const excludePath = path.join(root, '.git', 'info', 'exclude');
  const stateFiles = [
    path.join(root, '.skillshop-lock'),
    path.join(skillshopHome, 'repositories.json'),
    path.join(skillshopHome, 'global-skills.json'),
    excludePath
  ];
  const state = ['broken local lock\n', 'broken repository registry\n', 'broken global lock\n', '# preserved exclude\n'];
  try {
    fs.mkdirSync(skillshopHome, { recursive: true });
    for (let index = 0; index < stateFiles.length; index += 1) {
      fs.writeFileSync(stateFiles[index], state[index]);
    }
    const init = runInteractive(root, ['agents', 'init'], '');
    assert.equal(init.status, 0, init.stderr);
    const current = runInteractive(root, ['agents', '--check'], '');
    assert.equal(current.status, 0, current.stderr);
    const render = runInteractive(root, ['agents'], '');
    assert.equal(render.status, 0, render.stderr);
    for (let index = 0; index < stateFiles.length; index += 1) {
      assert.equal(fs.readFileSync(stateFiles[index], 'utf8'), state[index]);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('agents check remains isolated when project flags precede the command', () => {
  const leadingProjectOptions = [
    ['--project', '.', 'agents', '--check'],
    ['--project=.', 'agents', '--check']
  ];
  for (const args of leadingProjectOptions) {
    const root = createRepository();
    const outputPath = path.join(root, 'AGENTS.md');
    const templatePath = path.join(root, '.agents', 'instructions', 'AGENTS.template.md');
    const home = path.join(root, '.git', 'skillshop-test-home');
    const statePaths = [
      path.join(root, '.skillshop-lock'),
      path.join(home, 'repositories.json'),
      path.join(home, 'global-skills.json'),
      path.join(root, '.git', 'info', 'exclude')
    ];
    const state = [
      '{ malformed local lock\n',
      '{ malformed repository registry\n',
      '{ malformed global skill state\n',
      '# User exclude\n/preserved\n'
    ];

    try {
      run(root, ['agents', 'init']);
      fs.mkdirSync(home, { recursive: true });
      for (let index = 0; index < statePaths.length; index += 1) {
        fs.writeFileSync(statePaths[index], state[index]);
      }
      const outputBefore = fs.readFileSync(outputPath, 'utf8');
      const templateBefore = fs.readFileSync(templatePath, 'utf8');
      const result = runInteractive(root, args, '');

      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /are current/);
      assert.equal(fs.readFileSync(outputPath, 'utf8'), outputBefore);
      assert.equal(fs.readFileSync(templatePath, 'utf8'), templateBefore);
      for (let index = 0; index < statePaths.length; index += 1) {
        assert.equal(fs.readFileSync(statePaths[index], 'utf8'), state[index]);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test('global agents processes sibling fragments with --global alone', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const agentsDir = path.join(fakeHome, '.agents');
  fs.mkdirSync(agentsDir);
  fs.writeFileSync(path.join(agentsDir, '010_personal.block.md'), 'personal guidance\n');
  try {
    run(root, ['agents', '--global'], { HOME: fakeHome });
    assert.match(fs.readFileSync(path.join(agentsDir, 'AGENTS.md'), 'utf8'), /<!-- skillshop fragments: begin -->\npersonal guidance\n<!-- skillshop fragments: end -->/);
    assert.ok(fs.existsSync(path.join(fakeHome, '.codex', 'AGENTS.md')));
    assert.ok(fs.existsSync(path.join(fakeHome, '.copilot', 'copilot-instructions.md')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('skillshop reads legacy lockfiles and writes the new default', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    fs.renameSync(path.join(root, '.skillshop-lock'), path.join(root, '.skillz-lock'));
    run(root, ['list']);
    assert.ok(fs.existsSync(path.join(root, '.skillshop-lock')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'skillshop']);
    assert.equal(packageJson.bin.skillshop, './src/cli.js');
    assert.equal(packageJson.bin.sk, packageJson.bin.skillshop);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('deduplicates symlinked destinations without deleting the managed copy', () => {
  const root = createRepository();
  try {
    fs.mkdirSync(path.join(root, '.claude'));
    fs.symlinkSync('.claude', path.join(root, '.agents'));
    assert.equal(runInteractive(root, ['init'], '2,3\n').status, 0);
    run(root, ['changelog']);

    assert.deepEqual(readLock(root).skills.changelog.paths, ['.claude/skills/changelog']);
    assert.equal(runInteractive(root, ['config', 'agents'], '3\n').status, 0);
    run(root, ['update']);

    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md')));
    assert.deepEqual(readLock(root).skills.changelog.paths, ['.agents/skills/changelog']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('rejects local agent directories that resolve outside the repository', () => {
  const root = createRepository();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-external-'));
  try {
    fs.symlinkSync(external, path.join(root, '.agents'));
    assert.equal(runInteractive(root, ['init'], '3\n').status, 0);

    const install = runInteractive(root, ['changelog'], '');

    assert.equal(install.status, 1);
    assert.match(install.stderr, /agent skill directory resolves outside the project/);
    assert.ok(!fs.existsSync(path.join(external, 'skills')));
    assert.ok(!fs.existsSync(path.join(root, '.skillshop-lock')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(external, { recursive: true, force: true });
  }
});

test('reconfiguration does not overwrite an unmanaged destination', () => {
  const root = createRepository();
  try {
    assert.equal(runInteractive(root, ['init'], '1\n').status, 0);
    run(root, ['changelog']);
    const unmanagedManifest = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
    fs.mkdirSync(path.dirname(unmanagedManifest), { recursive: true });
    fs.writeFileSync(unmanagedManifest, 'unmanaged');
    assert.equal(runInteractive(root, ['config', 'agents'], '3\n').status, 0);

    const update = runInteractive(root, ['update'], '');

    assert.equal(update.status, 1);
    assert.match(update.stderr, /exists and is not managed/);
    assert.equal(fs.readFileSync(unmanagedManifest, 'utf8'), 'unmanaged');
    assert.ok(fs.existsSync(path.join(root, '.github', 'skills', 'changelog', 'SKILL.md')));
    assert.deepEqual(readLock(root).skills.changelog.paths, ['.github/skills/changelog']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('installs into .agents first and records only managed skills', () => {
  const root = createRepository();
  try {
    fs.mkdirSync(path.join(root, '.agents'));
    fs.mkdirSync(path.join(root, '.github'));
    fs.mkdirSync(path.join(root, '.agents', 'skills', 'manual'), { recursive: true });
    fs.writeFileSync(path.join(root, '.agents', 'skills', 'manual', 'SKILL.md'), 'manual');

    run(root, ['one-shot']);

    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'one-shot', 'SKILL.md')));
    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'skillshop', 'SKILL.md')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['one-shot', 'skillshop']);
    assert.deepEqual(
      readRegistry(path.join(root, '.git', 'skillshop-test-home')).repositories,
      [fs.realpathSync(root)]
    );

    assert.equal(spawnSync('git', ['check-ignore', '-q', '.skillshop-lock'], { cwd: root }).status, 0);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/one-shot/SKILL.md'], { cwd: root }).status, 0);
    const manualIgnored = spawnSync('git', ['check-ignore', '-q', '.agents/skills/manual/SKILL.md'], { cwd: root });
    assert.equal(manualIgnored.status, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('falls back to .github, then .codex, then creates .agents', async (t) => {
  for (const [label, existingDirectory, expectedDirectory] of [
    ['github', '.github', '.github'],
    ['codex', '.codex', '.codex'],
    ['default', null, '.agents']
  ]) {
    await t.test(label, () => {
      const root = createRepository();
      try {
        if (existingDirectory) fs.mkdirSync(path.join(root, existingDirectory));
        run(root, ['changelog']);

        const expected = path.join(root, expectedDirectory, 'skills');
        assert.ok(fs.existsSync(path.join(expected, 'changelog', 'SKILL.md')));
        assert.ok(fs.existsSync(path.join(expected, 'skillshop', 'SKILL.md')));
        assert.deepEqual(readLock(root).skills.changelog.paths, [`${expectedDirectory}/skills/changelog`]);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

test('accepts exact versions and rejects unavailable versions', () => {
  const root = createRepository();
  try {
    run(root, ['one-shot', '--version', '2026.8.21']);
    assert.equal(readLock(root).skills['one-shot'].version, '2026.8.21');

    const mismatch = spawnSync(process.execPath, [cliPath, 'one-shot@1.0.0'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLSHOP_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /is unavailable/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('normalizes version 1 lock entries when rewriting the lockfile', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const current = readLock(root);
    const legacy = {
      lockfileVersion: 1,
      registry: 'local',
      skills: Object.fromEntries(Object.entries(current.skills).map(([name, entry]) => [name, {
        version: entry.version,
        author: entry.author,
        path: entry.paths[0]
      }]))
    };
    fs.writeFileSync(path.join(root, '.skillshop-lock'), `${JSON.stringify(legacy, null, 2)}\n`);

    run(root, ['update', 'changelog']);

    const normalized = readLock(root);
    assert.equal(normalized.lockfileVersion, 2);
    assert.deepEqual(normalized.skills.changelog.paths, ['.agents/skills/changelog']);
    assert.deepEqual(normalized.skills.skillshop.paths, ['.agents/skills/skillshop']);
    assert.ok(!('path' in normalized.skills.skillshop));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('updates every locked skill without adopting unlisted directories', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const installedManifest = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
    const unmanagedManifest = path.join(root, '.agents', 'skills', 'manual', 'SKILL.md');
    fs.writeFileSync(installedManifest, 'locally modified');
    fs.mkdirSync(path.dirname(unmanagedManifest), { recursive: true });
    fs.writeFileSync(unmanagedManifest, 'unmanaged');

    run(root, ['update']);

    assert.equal(
      fs.readFileSync(installedManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(fs.readFileSync(unmanagedManifest, 'utf8'), 'unmanaged');
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'skillshop']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('install refreshes every locked skill before adding the requested skill', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    run(root, ['one-shot']);
    const changelogManifest = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
    const skillshopManifest = path.join(root, '.agents', 'skills', 'skillshop', 'SKILL.md');
    fs.writeFileSync(changelogManifest, 'locally modified');
    fs.writeFileSync(skillshopManifest, 'locally modified');

    run(root, ['ship']);

    assert.equal(
      fs.readFileSync(changelogManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(
      fs.readFileSync(skillshopManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'skillshop', 'SKILL.md'), 'utf8')
    );
    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'ship', 'SKILL.md')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'one-shot', 'ship', 'skillshop']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('uninstalls only a named locked skill and updates the lockfile', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const unmanagedManifest = path.join(root, '.agents', 'skills', 'manual', 'SKILL.md');
    fs.mkdirSync(path.dirname(unmanagedManifest), { recursive: true });
    fs.writeFileSync(unmanagedManifest, 'unmanaged');

    const output = run(root, ['uninstall', 'changelog']);

    assert.match(output, /^Uninstalled changelog /m);
    assert.ok(!fs.existsSync(path.join(root, '.agents', 'skills', 'changelog')));
    assert.equal(fs.readFileSync(unmanagedManifest, 'utf8'), 'unmanaged');
    assert.deepEqual(Object.keys(readLock(root).skills), ['skillshop']);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/changelog'], { cwd: root }).status, 1);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/skillshop/SKILL.md'], { cwd: root }).status, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('update does not restore a skill removed from the lockfile', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    run(root, ['uninstall', 'skillshop']);
    run(root, ['update']);

    assert.ok(!fs.existsSync(path.join(root, '.agents', 'skills', 'skillshop')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('uninstall rejects skills that are not managed by the project lockfile', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const unmanagedManifest = path.join(root, '.agents', 'skills', 'manual', 'SKILL.md');
    fs.mkdirSync(path.dirname(unmanagedManifest), { recursive: true });
    fs.writeFileSync(unmanagedManifest, 'unmanaged');

    const result = spawnSync(process.execPath, [cliPath, 'rm', 'manual'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, SKILLSHOP_HOME: path.join(root, '.git', 'skillshop-test-home') }
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /manual is not listed/);
    assert.equal(fs.readFileSync(unmanagedManifest, 'utf8'), 'unmanaged');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('installs and uninstalls a global skill without creating a lockfile', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const env = { ...process.env, HOME: fakeHome };
  try {
    execFileSync(process.execPath, [cliPath, 'one-shot', '--global'], {
      cwd: root,
      encoding: 'utf8',
      env
    });

    const output = execFileSync(process.execPath, [cliPath, 'remove', 'one-shot', '--global'], {
      cwd: root,
      encoding: 'utf8',
      env
    });

    assert.match(output, /^Uninstalled one-shot /m);
    assert.ok(!fs.existsSync(path.join(fakeHome, '.agents', 'skills', 'one-shot')));
    assert.ok(!fs.existsSync(path.join(root, '.skillshop-lock')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('installs the grilling skill globally by its registry name', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  try {
    run(root, ['grilling', '--global'], {
      HOME: fakeHome,
      SKILLSHOP_HOME: path.join(fakeHome, '.skillshop')
    });
    const manifest = path.join(fakeHome, '.agents', 'skills', 'grilling', 'SKILL.md');
    assert.ok(fs.existsSync(manifest));
    assert.match(fs.readFileSync(manifest, 'utf8'), /^---\nname: grilling\n/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('pushes updates to every centrally registered repository and prunes missing repositories', () => {
  const firstRoot = createRepository();
  const secondRoot = createRepository();
  const registryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-registry-'));
  const env = { SKILLZ_HOME: registryDirectory };
  try {
    run(firstRoot, ['changelog'], env);
    run(secondRoot, ['one-shot'], env);
    const firstManifest = path.join(firstRoot, '.agents', 'skills', 'changelog', 'SKILL.md');
    const secondManifest = path.join(secondRoot, '.agents', 'skills', 'one-shot', 'SKILL.md');
    fs.writeFileSync(firstManifest, 'locally modified');
    fs.writeFileSync(secondManifest, 'locally modified');

    run(firstRoot, ['update', '--push'], env);

    assert.equal(
      fs.readFileSync(firstManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(
      fs.readFileSync(secondManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'one-shot', 'SKILL.md'), 'utf8')
    );
    assert.deepEqual(
      readRegistry(registryDirectory).repositories,
      [fs.realpathSync(firstRoot), fs.realpathSync(secondRoot)].sort()
    );

    fs.rmSync(secondRoot, { recursive: true, force: true });
    run(firstRoot, ['update', '--push'], env);
    assert.deepEqual(readRegistry(registryDirectory).repositories, [fs.realpathSync(firstRoot)]);

    const globalUpdate = spawnSync(process.execPath, [cliPath, 'update', '--global'], {
      cwd: firstRoot,
      encoding: 'utf8',
      env: { ...process.env, SKILLZ_HOME: registryDirectory }
    });
    assert.equal(globalUpdate.status, 1);
    assert.match(globalUpdate.stderr, /global updates are not tracked/);
  } finally {
    fs.rmSync(firstRoot, { recursive: true, force: true });
    fs.rmSync(secondRoot, { recursive: true, force: true });
    fs.rmSync(registryDirectory, { recursive: true, force: true });
  }
});

test('migrates existing lockfile repositories, excludes dependencies, and untracks them', () => {
  const searchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-migrate-'));
  const firstRoot = path.join(searchRoot, 'first');
  const secondRoot = path.join(searchRoot, 'second');
  const oldRegistry = path.join(searchRoot, 'old-registry');
  const registryDirectory = path.join(searchRoot, 'registry');
  fs.mkdirSync(firstRoot);
  fs.mkdirSync(secondRoot);
  execFileSync('git', ['init', '-q'], { cwd: firstRoot });
  execFileSync('git', ['init', '-q'], { cwd: secondRoot });

  try {
    run(firstRoot, ['changelog'], { SKILLZ_HOME: oldRegistry });
    run(secondRoot, ['one-shot'], { SKILLZ_HOME: oldRegistry });

    for (const root of [firstRoot, secondRoot]) {
      execFileSync('git', ['add', '-f', '.skillshop-lock', '.agents/skills'], { cwd: root });
      fs.writeFileSync(path.join(root, '.git', 'info', 'exclude'), '');
    }

    run(firstRoot, ['migrate', searchRoot], { SKILLZ_HOME: registryDirectory });

    assert.deepEqual(
      readRegistry(registryDirectory).repositories,
      [fs.realpathSync(firstRoot), fs.realpathSync(secondRoot)].sort()
    );
    for (const root of [firstRoot, secondRoot]) {
      assert.equal(execFileSync('git', ['ls-files', '.skillshop-lock', '.agents/skills'], { cwd: root, encoding: 'utf8' }), '');
      assert.equal(spawnSync('git', ['check-ignore', '-q', '.skillshop-lock'], { cwd: root }).status, 0);
      assert.ok(fs.existsSync(path.join(root, '.skillshop-lock')));
      assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'skillshop', 'SKILL.md')));
    }
  } finally {
    fs.rmSync(searchRoot, { recursive: true, force: true });
  }
});

test('every listed registry skill has author and version metadata', () => {
  const root = createRepository();
  const output = run(root, ['list']);
  fs.rmSync(root, { recursive: true, force: true });
  for (const name of [
    'architecture-scanner',
    'change-review',
    'changelog',
    'code-buddy',
    'design-system-catalog',
    'flare',
    'grilling',
    'install-sigmap',
    'one-shot',
    'release',
    'shadow-clone',
    'ship',
    'shots',
    'skillshop',
    'transcript-clean',
    'transcript-edit',
    'vitest',
    'workleaf',
    'worktree'
  ]) {
    assert.match(output, new RegExp(`^${name}@.+ — .+$`, 'm'));
  }
});

test('every command repairs its own metadata without replacing custom content or adopting other skills', async (t) => {
  for (const args of [[], ['--help'], ['--version'], ['list'], ['init'], ['config', 'agents'], ['--unknown']]) {
    await t.test(args.join(' ') || 'no arguments', () => {
      const root = createRepository();
      try {
        run(root, ['changelog']);
        const manifestPath = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
        const externalPath = path.join(root, '.agents', 'skills', 'external', 'SKILL.md');
        fs.mkdirSync(path.dirname(externalPath), { recursive: true });
        fs.writeFileSync(externalPath, 'external content without frontmatter');
        const externalLock = '{"skills":{"external":{"source":"some/repo"}}}\n';
        fs.writeFileSync(path.join(root, 'skills-lock.json'), externalLock);
        fs.writeFileSync(manifestPath, '---\nname: wrong-name\ndescription: My local description\nlicense: MIT\nmetadata:\n  custom: keep-me\n---\n\nMy hand-written body.\n');
        const lock = readLock(root);
        lock.skills.changelog.version = 'my-installed-version';
        lock.skills.changelog.author = 'Original Author';
        fs.writeFileSync(path.join(root, '.skillshop-lock'), JSON.stringify(lock));
        fs.writeFileSync(path.join(root, '.git', 'info', 'exclude'), '# personal exclusion\n/personal\n');
        const registryDirectory = path.join(root, '.git', 'skillshop-test-home');
        fs.writeFileSync(path.join(registryDirectory, 'repositories.json'), JSON.stringify({ registryVersion: 1, repositories: [path.join(root, 'gone')] }));

        const result = runInteractive(root, args, '3\n');
        assert.equal(result.status, args[0] === '--unknown' ? 1 : 0, result.stderr);
        const repaired = fs.readFileSync(manifestPath, 'utf8');
        assert.match(repaired, /^name: "changelog"$/m);
        assert.match(repaired, /^description: My local description$/m);
        assert.match(repaired, /^license: MIT$/m);
        assert.match(repaired, /^  custom: keep-me$/m);
        assert.match(repaired, /^  author: "Original Author"$/m);
        assert.match(repaired, /^  version: "my-installed-version"$/m);
        assert.ok(repaired.endsWith('\n\nMy hand-written body.\n'));
        assert.equal(fs.readFileSync(externalPath, 'utf8'), 'external content without frontmatter');
        assert.equal(fs.readFileSync(path.join(root, 'skills-lock.json'), 'utf8'), externalLock);
        assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'skillshop']);
        assert.deepEqual(readRegistry(registryDirectory).repositories, [fs.realpathSync(root)]);
        const excludes = fs.readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
        assert.match(excludes, /# personal exclusion\n\/personal/);
        assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/changelog/SKILL.md'], { cwd: root }).status, 0);
        assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/external/SKILL.md'], { cwd: root }).status, 1);
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  }
});

test('cleanup prunes missing copies, normalizes legacy locks, and does not resurrect deleted skills', () => {
  const root = createRepository();
  try {
    assert.equal(runInteractive(root, ['init'], '1,3\n').status, 0);
    run(root, ['changelog']);
    const lock = readLock(root);
    fs.rmSync(path.join(root, '.github', 'skills', 'changelog'), { recursive: true });
    for (const target of lock.skills.skillshop.paths) fs.rmSync(path.join(root, target), { recursive: true });
    fs.writeFileSync(path.join(root, '.skillshop-lock'), JSON.stringify({
      ...lock, lockfileVersion: 1,
      skills: { ...lock.skills, missing: { path: '.agents/skills/missing', author: 'A', version: 'old' } }
    }));

    run(root, ['--help']);

    assert.equal(readLock(root).lockfileVersion, 2);
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog']);
    assert.deepEqual(readLock(root).skills.changelog.paths, ['.agents/skills/changelog']);
    assert.ok(!fs.existsSync(path.join(root, '.github', 'skills', 'changelog')));
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.github/skills/changelog/SKILL.md'], { cwd: root }).status, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('cleanup restores absent frontmatter and is idempotent', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const manifestPath = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
    const body = '# My local skill\n\nHand-written content.\n';
    fs.writeFileSync(manifestPath, body);
    const lock = readLock(root);
    delete lock.skills.changelog.author;
    delete lock.skills.changelog.version;
    fs.writeFileSync(path.join(root, '.skillshop-lock'), JSON.stringify(lock));

    run(root, ['list']);

    assert.ok(fs.readFileSync(manifestPath, 'utf8').endsWith(body));
    assert.equal(readLock(root).skills.changelog.author, 'Daniel Fosco');
    assert.equal(readLock(root).skills.changelog.version, '2026.8.30');
    const files = [manifestPath, path.join(root, '.skillshop-lock'), path.join(root, '.git', 'info', 'exclude'), path.join(root, '.git', 'skillshop-test-home', 'repositories.json')];
    for (const file of files) fs.utimesSync(file, new Date('2000-01-01'), new Date('2000-01-01'));
    const before = files.map((file) => fs.statSync(file).mtimeMs);
    run(root, ['list']);
    assert.deepEqual(files.map((file) => fs.statSync(file).mtimeMs), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('cleanup preserves multiline descriptions, custom nested metadata, and CRLF bodies', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const manifestPath = path.join(root, '.agents', 'skills', 'changelog', 'SKILL.md');
    const contents = '---\r\nname: changelog\r\ndescription: |\r\n  My description\r\nmetadata:\r\n    custom:\r\n        author: Nested author\r\n    author: Old attribution\r\n    version: Wrong version\r\n---\r\n\r\nCustom body\r\n';
    fs.writeFileSync(manifestPath, contents);

    run(root, ['--version']);

    const repaired = fs.readFileSync(manifestPath, 'utf8');
    assert.ok(repaired.includes('description: |\r\n  My description'));
    assert.ok(repaired.includes('    custom:\r\n        author: Nested author'));
    assert.ok(repaired.includes('    author: "Daniel Fosco"\r\n    version: "2026.8.30"'));
    assert.ok(repaired.endsWith('\r\n\r\nCustom body\r\n'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('global cleanup repairs only explicitly recorded installs and works outside Git', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const env = { HOME: fakeHome, SKILLZ_HOME: path.join(fakeHome, '.skillshop') };
  try {
    run(fakeHome, ['one-shot', '--global'], env);
    const manifestPath = path.join(fakeHome, '.agents', 'skills', 'one-shot', 'SKILL.md');
    const externalPath = path.join(fakeHome, '.agents', 'skills', 'external', 'SKILL.md');
    fs.mkdirSync(path.dirname(externalPath), { recursive: true });
    fs.writeFileSync(externalPath, 'external body');
    const externalLockPath = path.join(fakeHome, '.agents', '.skill-lock.json');
    fs.writeFileSync(externalLockPath, '{"version":3,"skills":{}}\n');
    fs.writeFileSync(manifestPath, '# My global copy\n');

    run(fakeHome, ['--help'], env);

    assert.ok(fs.readFileSync(manifestPath, 'utf8').endsWith('# My global copy\n'));
    assert.match(fs.readFileSync(manifestPath, 'utf8'), /author: "Daniel Fosco"/);
    assert.equal(fs.readFileSync(externalPath, 'utf8'), 'external body');
    assert.equal(fs.readFileSync(externalLockPath, 'utf8'), '{"version":3,"skills":{}}\n');
    assert.ok(!fs.existsSync(path.join(fakeHome, '.skillshop-lock')));
    const recordPath = path.join(env.SKILLZ_HOME, 'global-skills.json');
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(recordPath)).skills), ['one-shot']);
    fs.rmSync(path.dirname(manifestPath), { recursive: true });
    run(fakeHome, ['list'], env);
    assert.deepEqual(JSON.parse(fs.readFileSync(recordPath)).skills, {});
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('cleanup refuses invalid lock paths without changing installed content', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    const lock = readLock(root);
    lock.skills.changelog.paths = ['../skills/changelog'];
    fs.writeFileSync(path.join(root, '.skillshop-lock'), JSON.stringify(lock));
    const manifestPath = path.join(root, '.agents', 'skills', 'skillshop', 'SKILL.md');
    fs.writeFileSync(manifestPath, 'leave this alone');

    const result = runInteractive(root, ['--help'], '');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /points outside the project/);
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), 'leave this alone');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('global reinstall preserves the recorded metadata of copies in previous agent paths', () => {
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-home-'));
  const env = { HOME: fakeHome, SKILLZ_HOME: path.join(fakeHome, '.skillshop') };
  try {
    assert.equal(runInteractive(fakeHome, ['init'], '2\n', env).status, 0);
    run(fakeHome, ['one-shot', '--global'], env);
    const oldPath = path.join(fakeHome, '.claude', 'skills', 'one-shot');
    const recordPath = path.join(env.SKILLZ_HOME, 'global-skills.json');
    const record = JSON.parse(fs.readFileSync(recordPath));
    record.skills['one-shot'].copies[oldPath] = { author: 'Original Author', version: 'old-copy-version' };
    fs.writeFileSync(recordPath, JSON.stringify(record));
    fs.writeFileSync(path.join(oldPath, 'SKILL.md'), 'Old custom body\n');

    assert.equal(runInteractive(fakeHome, ['config', 'agents'], '3\n', env).status, 0);
    run(fakeHome, ['one-shot', '--global'], env);

    const installed = JSON.parse(fs.readFileSync(recordPath)).skills['one-shot'];
    assert.equal(installed.copies[oldPath].version, 'old-copy-version');
    assert.equal(installed.copies[path.join(fakeHome, '.agents', 'skills', 'one-shot')].version, '2026.8.21');
    assert.match(fs.readFileSync(path.join(oldPath, 'SKILL.md'), 'utf8'), /version: "old-copy-version"/);
    assert.ok(fs.readFileSync(path.join(oldPath, 'SKILL.md'), 'utf8').endsWith('Old custom body\n'));
  } finally {
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});
