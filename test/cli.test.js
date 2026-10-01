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
const agentsBlock = `<!-- skillz agents: begin v${packageJson.version} -->\n${composedInstructions}\n<!-- skillz agents: end -->`;

function createRepository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-test-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  return root;
}

function run(root, args, extraEnv = {}) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      SKILLZ_HOME: path.join(root, '.git', 'skillz-test-home'),
      ...extraEnv
    }
  });
}

function readLock(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.skillz-lock'), 'utf8'));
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
      SKILLZ_HOME: path.join(root, '.git', 'skillz-test-home'),
      ...extraEnv
    }
  });
}

test('init prompts once for agents and points to the reconfiguration command', () => {
  const root = createRepository();
  const configDirectory = path.join(root, '.git', 'skillz-test-home');
  try {
    const first = runInteractive(root, ['init'], '1, 2, 4\n');

    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /Which agents do you use\?/);
    assert.match(first.stdout, /skillz config agents/);
    assert.deepEqual(readConfig(configDirectory), {
      configVersion: 1,
      agents: ['copilot', 'claude', 'opencode']
    });

    const second = runInteractive(root, ['init'], '');
    assert.equal(second.status, 0, second.stderr);
    assert.doesNotMatch(second.stdout, /Enter numbers/);
    assert.match(second.stdout, /Agents already configured: Copilot, Claude, OpenCode/);
    assert.match(second.stdout, /skillz config agents/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('init reports a useful error when agent selection receives EOF', () => {
  const root = createRepository();
  try {
    const result = runInteractive(root, ['init'], '');

    assert.equal(result.status, 1);
    assert.match(result.stderr, /skillz: agent selection requires an answer/);
    assert.doesNotMatch(result.stderr, /unsettled top-level await/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('upgrade installs the latest package globally from GitHub', () => {
  const root = createRepository();
  const binDirectory = path.join(root, 'bin');
  const npmPath = path.join(binDirectory, 'npm');
  const argsPath = path.join(root, 'npm-args');
  fs.mkdirSync(binDirectory);
  fs.writeFileSync(npmPath, `#!/bin/sh\nprintf '%s\\n' "$@" > "${argsPath}"\n`);
  fs.chmodSync(npmPath, 0o755);

  try {
    run(root, ['upgrade'], { PATH: `${binDirectory}:${process.env.PATH}` });
    assert.equal(fs.readFileSync(argsPath, 'utf8'), 'install\n--global\ngithub:dfosco/skillz\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('config agents replaces the saved multi-selection', () => {
  const root = createRepository();
  const configDirectory = path.join(root, '.git', 'skillz-test-home');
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
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-home-'));
  const configDirectory = path.join(fakeHome, '.skillz');
  const env = { HOME: fakeHome, SKILLZ_HOME: configDirectory };
  try {
    assert.equal(runInteractive(root, ['init'], '1,2,3,4\n', env).status, 0);
    run(root, ['one-shot'], env);

    for (const directory of ['.github', '.claude', '.agents']) {
      assert.ok(fs.existsSync(path.join(root, directory, 'skills', 'one-shot', 'SKILL.md')));
      assert.ok(fs.existsSync(path.join(root, directory, 'skills', 'skillz', 'SKILL.md')));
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

test('installs agents instructions into managed blocks in local and selected global files', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-home-'));
  const defaultHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-home-'));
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
    assert.match(rerun, /Agents instructions already installed at/);
    run(root, ['agents', '--global', '--codex'], env);
    assert.ok(!fs.existsSync(copilotTarget));
    run(root, ['agents', '--global', '--copilot'], env);
    run(root, ['agents', '--global'], { HOME: defaultHome });

    assert.equal(fs.readFileSync(localTarget, 'utf8'), `local instructions\n\n${agentsBlock}\n`);
    assert.equal(fs.readFileSync(codexTarget, 'utf8'), `codex instructions\n\n${agentsBlock}\n`);
    assert.equal(fs.readFileSync(copilotTarget, 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(defaultHome, '.agents', 'AGENTS.md'), 'utf8'), `${agentsBlock}\n`);
    assert.equal(fs.readFileSync(path.join(defaultHome, '.copilot', 'copilot-instructions.md'), 'utf8'), `${agentsBlock}\n`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
    fs.rmSync(defaultHome, { recursive: true, force: true });
  }
});

test('refreshes stale managed agents instructions in place', () => {
  const root = createRepository();
  try {
    const target = path.join(root, 'AGENTS.md');
    fs.writeFileSync(
      target,
      'before\n\n<!-- skillz agents: begin v0.0.1 -->\nstale guidance\n<!-- skillz agents: end -->\n\nafter\n'
    );

    const output = run(root, ['agents']);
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
  try {
    const target = path.join(root, 'AGENTS.md');
    fs.writeFileSync(target, `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`);

    run(root, ['agents']);
    const migrated = fs.readFileSync(target, 'utf8');
    assert.equal(migrated, `user\n\n${agentsBlock}\n`);
    assert.doesNotMatch(migrated, /AGENTS\.md@/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('migrates repeated legacy installations and preserves surrounding user content', () => {
  const root = createRepository();
  try {
    const target = path.join(root, 'AGENTS.md');
    fs.writeFileSync(
      target,
      `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.2.0 -->\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n\ntail\n`
    );

    run(root, ['agents']);
    assert.equal(
      fs.readFileSync(target, 'utf8'),
      `user\n\n${agentsBlock}\n\ntail\n`
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('refuses to migrate edited legacy guidance and leaves the file untouched', () => {
  const root = createRepository();
  try {
    const target = path.join(root, 'AGENTS.md');
    const edited = legacyAgentsContent.replace('- Brevity must not hide', '- Edited line');
    const original = `user\n\n${edited}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`;
    fs.writeFileSync(target, original);

    const result = runInteractive(root, ['agents'], '');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /unrecognized legacy skillz agents marker/);
    assert.equal(fs.readFileSync(target, 'utf8'), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('agents validates every global target before writing any of them', () => {
  const root = createRepository();
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-home-'));
  try {
    const codexTarget = path.join(fakeHome, '.agents', 'AGENTS.md');
    const copilotTarget = path.join(fakeHome, '.copilot', 'copilot-instructions.md');
    fs.mkdirSync(path.dirname(codexTarget), { recursive: true });
    fs.mkdirSync(path.dirname(copilotTarget), { recursive: true });
    fs.writeFileSync(codexTarget, 'codex instructions\n');
    fs.writeFileSync(copilotTarget, 'broken\n\n<!-- skillz agents: begin v0.0.1 -->\nno end marker\n');

    const result = runInteractive(root, ['agents', '--global'], '', { HOME: fakeHome });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /markers are malformed/);
    assert.equal(fs.readFileSync(codexTarget, 'utf8'), 'codex instructions\n');
    assert.equal(fs.readFileSync(copilotTarget, 'utf8'), 'broken\n\n<!-- skillz agents: begin v0.0.1 -->\nno end marker\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('does not create a missing local AGENTS.md', () => {
  const root = createRepository();
  try {
    const output = run(root, ['agents']);

    assert.match(output, /No local AGENTS.md found/);
    assert.ok(!fs.existsSync(path.join(root, 'AGENTS.md')));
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
  const external = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-external-'));
  try {
    fs.symlinkSync(external, path.join(root, '.agents'));
    assert.equal(runInteractive(root, ['init'], '3\n').status, 0);

    const install = runInteractive(root, ['changelog'], '');

    assert.equal(install.status, 1);
    assert.match(install.stderr, /agent skill directory resolves outside the project/);
    assert.ok(!fs.existsSync(path.join(external, 'skills')));
    assert.ok(!fs.existsSync(path.join(root, '.skillz-lock')));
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
    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'skillz', 'SKILL.md')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['one-shot', 'skillz']);
    assert.deepEqual(
      readRegistry(path.join(root, '.git', 'skillz-test-home')).repositories,
      [fs.realpathSync(root)]
    );

    assert.equal(spawnSync('git', ['check-ignore', '-q', '.skillz-lock'], { cwd: root }).status, 0);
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
        assert.ok(fs.existsSync(path.join(expected, 'skillz', 'SKILL.md')));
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
      encoding: 'utf8'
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
    fs.writeFileSync(path.join(root, '.skillz-lock'), `${JSON.stringify(legacy, null, 2)}\n`);

    run(root, ['update', 'changelog']);

    const normalized = readLock(root);
    assert.equal(normalized.lockfileVersion, 2);
    assert.deepEqual(normalized.skills.changelog.paths, ['.agents/skills/changelog']);
    assert.deepEqual(normalized.skills.skillz.paths, ['.agents/skills/skillz']);
    assert.ok(!('path' in normalized.skills.skillz));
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
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'skillz']);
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
    const skillzManifest = path.join(root, '.agents', 'skills', 'skillz', 'SKILL.md');
    fs.writeFileSync(changelogManifest, 'locally modified');
    fs.writeFileSync(skillzManifest, 'locally modified');

    run(root, ['ship']);

    assert.equal(
      fs.readFileSync(changelogManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(
      fs.readFileSync(skillzManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skills-content', 'skillz', 'SKILL.md'), 'utf8')
    );
    assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'ship', 'SKILL.md')));
    assert.deepEqual(Object.keys(readLock(root).skills), ['changelog', 'one-shot', 'ship', 'skillz']);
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
    assert.deepEqual(Object.keys(readLock(root).skills), ['skillz']);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/changelog'], { cwd: root }).status, 1);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/skillz/SKILL.md'], { cwd: root }).status, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('update does not restore a skill removed from the lockfile', () => {
  const root = createRepository();
  try {
    run(root, ['changelog']);
    run(root, ['uninstall', 'skillz']);
    run(root, ['update']);

    assert.ok(!fs.existsSync(path.join(root, '.agents', 'skills', 'skillz')));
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
      encoding: 'utf8'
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
  const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-home-'));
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
    assert.ok(!fs.existsSync(path.join(root, '.skillz-lock')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(fakeHome, { recursive: true, force: true });
  }
});

test('pushes updates to every centrally registered repository and prunes missing repositories', () => {
  const firstRoot = createRepository();
  const secondRoot = createRepository();
  const registryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-registry-'));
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
  const searchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillz-migrate-'));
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
      execFileSync('git', ['add', '-f', '.skillz-lock', '.agents/skills'], { cwd: root });
      fs.writeFileSync(path.join(root, '.git', 'info', 'exclude'), '');
    }

    run(firstRoot, ['migrate', searchRoot], { SKILLZ_HOME: registryDirectory });

    assert.deepEqual(
      readRegistry(registryDirectory).repositories,
      [fs.realpathSync(firstRoot), fs.realpathSync(secondRoot)].sort()
    );
    for (const root of [firstRoot, secondRoot]) {
      assert.equal(execFileSync('git', ['ls-files', '.skillz-lock', '.agents/skills'], { cwd: root, encoding: 'utf8' }), '');
      assert.equal(spawnSync('git', ['check-ignore', '-q', '.skillz-lock'], { cwd: root }).status, 0);
      assert.ok(fs.existsSync(path.join(root, '.skillz-lock')));
      assert.ok(fs.existsSync(path.join(root, '.agents', 'skills', 'skillz', 'SKILL.md')));
    }
  } finally {
    fs.rmSync(searchRoot, { recursive: true, force: true });
  }
});

test('every listed registry skill has author and version metadata', () => {
  const output = run(repositoryRoot, ['list']);
  for (const name of [
    'architecture-scanner',
    'change-review',
    'changelog',
    'clips',
    'code-buddy',
    'design-system-catalog',
    'flare',
    'install-sigmap',
    'interface-craft',
    'loopz',
    'one-shot',
    'release',
    'shadow-clone',
    'ship',
    'shots',
    'skillz',
    'transcript-clean',
    'transcript-edit',
    'vitest',
    'workleaf',
    'worktree'
  ]) {
    assert.match(output, new RegExp(`^${name}@.+ — .+$`, 'm'));
  }
});
