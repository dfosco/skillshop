import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectManifest, globalManifest, readProjectState, readGlobalState, seedLegacyProject } from './helpers/installation-state.js';
import { commitDownloadedPersonalSkill } from '../src/personal-library.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

function fixture(name = 'skillshop-library-test') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  const home = path.join(root, 'home');
  const state = path.join(home, '.skillshop');
  fs.mkdirSync(home, { recursive: true });
  return { root, home, state, env: { ...process.env, HOME: home, SKILLSHOP_HOME: state } };
}

function repository(root) {
  const project = path.join(root, 'project');
  fs.mkdirSync(project, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: project });
  return project;
}

function run(cwd, args, env) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8', env });
}

function runOk(cwd, args, env) {
  const result = run(cwd, args, env);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function skill(root, name, body = 'Personal source body.\n') {
  const directory = path.join(root, name);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'SKILL.md'), `---\nname: ${name}\ndescription: Personal ${name} skill.\n---\n\n${body}`);
  return directory;
}

function digest(filePath) {
  return fs.readFileSync(filePath);
}

test('help lists the selected library and reflects additions and removals without bundled fallback', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.root, 'personal-source');
  const first = skill(library, 'my-review');
  try {
    runOk(cwd, ['library', 'init', library], f.env);
    for (const args of [[], ['--help'], ['-h'], ['help']]) {
      const output = runOk(cwd, args, f.env);
      assert.ok(output.includes(`Available skills (${library}):\n  my-review`));
      assert.doesNotMatch(output, /\n  one-shot\n/);
    }

    const added = skill(library, 'new-notes');
    let output = runOk(cwd, ['--help'], f.env);
    assert.match(output, /\n  my-review\n  new-notes\n/);
    assert.match(runOk(cwd, ['list'], f.env), /new-notes/);

    fs.rmSync(first, { recursive: true, force: true });
    fs.rmSync(added, { recursive: true, force: true });
    output = runOk(cwd, ['--help'], f.env);
    assert.ok(output.includes(`Available skills (${library}):\n  (none)`));
    assert.doesNotMatch(output, /\n  my-review\n|\n  new-notes\n|\n  one-shot\n/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('help for a selected library does not require the bundled skill registry', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.root, 'personal-source');
  const runtime = path.join(f.root, 'runtime-without-bundled-skills');
  try {
    skill(library, 'my-review');
    runOk(cwd, ['library', 'init', library], f.env);
    fs.mkdirSync(runtime);
    fs.cpSync(path.join(repositoryRoot, 'src'), path.join(runtime, 'src'), { recursive: true });
    fs.copyFileSync(path.join(repositoryRoot, 'package.json'), path.join(runtime, 'package.json'));
    const result = spawnSync(process.execPath, [path.join(runtime, 'src', 'cli.js'), '--help'], {
      cwd,
      encoding: 'utf8',
      env: f.env
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.ok(result.stdout.includes(`Available skills (${library}):\n  my-review`));
    assert.equal(fs.existsSync(path.join(runtime, 'skills-content')), false);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('agents renders either selected library instruction layout locally and globally', () => {
  for (const directory of ['agents-content', 'agents']) {
    const f = fixture();
    const cwd = repository(f.root);
    const library = path.join(f.home, 'skillshop-library');
    const source = path.join(library, directory);
    const globalTarget = path.join(f.home, '.agents', 'AGENTS.md');
    const localTarget = path.join(cwd, 'AGENTS.md');
    try {
      runOk(cwd, ['library', 'init'], f.env);
      fs.mkdirSync(source);
      fs.writeFileSync(path.join(source, 'AGENTS.md'), '# Library instructions\n\n{{ blocks }}\n');
      fs.writeFileSync(path.join(source, 'memory.block.md'), 'Remember the library policy.\n');
      fs.mkdirSync(path.dirname(globalTarget), { recursive: true });
      fs.writeFileSync(globalTarget, 'Personal preface\n\n<!-- skillshop agents: begin v0.0.1 -->\nOld bundled policy\n<!-- skillshop agents: end -->\n\nPersonal footer\n');
      fs.writeFileSync(path.join(path.dirname(globalTarget), 'local.block.md'), 'Destination-only policy.\n');
      fs.writeFileSync(localTarget, 'Project preface\n');

      runOk(cwd, ['agents', '--global'], f.env);
      runOk(cwd, ['agents'], f.env);
      for (const target of [
        globalTarget,
        path.join(f.home, '.codex', 'AGENTS.md'),
        path.join(f.home, '.copilot', 'copilot-instructions.md'),
        localTarget
      ]) {
        const content = fs.readFileSync(target, 'utf8');
        assert.match(content, /# Library instructions\n\nRemember the library policy\./);
        assert.doesNotMatch(content, /Baseline tone|Old bundled policy/);
      }
      const installed = fs.readFileSync(globalTarget, 'utf8');
      assert.ok(installed.startsWith('Personal preface\n'));
      assert.match(installed, /Personal footer\n/);
      assert.match(installed, /Destination-only policy\./);
      assert.ok(fs.readFileSync(localTarget, 'utf8').startsWith('Project preface\n'));

      fs.writeFileSync(path.join(source, 'memory.block.md'), 'Updated memory policy.\n');
      runOk(cwd, ['agents', '--global'], f.env);
      const updated = fs.readFileSync(globalTarget, 'utf8');
      assert.match(updated, /Updated memory policy\./);
      assert.doesNotMatch(updated, /Remember the library policy/);
      assert.equal(runOk(cwd, ['agents', '--global'], f.env).match(/already installed/g).length, 3);
    } finally {
      fs.rmSync(f.root, { recursive: true, force: true });
    }
  }
});

test('agents prefers agents-content and retains bundled fallback without library instruction sources', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.home, 'skillshop-library');
  const target = path.join(f.home, '.agents', 'AGENTS.md');
  try {
    runOk(cwd, ['library', 'init'], f.env);
    runOk(cwd, ['agents', '--global'], f.env);
    assert.match(fs.readFileSync(target, 'utf8'), /Baseline tone/);

    for (const directory of ['agents-content', 'agents']) {
      const source = path.join(library, directory);
      fs.mkdirSync(source);
      fs.writeFileSync(path.join(source, 'AGENTS.md'), `Policy from ${directory}.\n`);
    }
    runOk(cwd, ['agents', '--global'], f.env);
    const content = fs.readFileSync(target, 'utf8');
    assert.match(content, /Policy from agents-content\./);
    assert.doesNotMatch(content, /Policy from agents\.|Baseline tone/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('invalid library instruction sources leave destinations unchanged and do not affect project-owned templates', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.home, 'skillshop-library');
  const source = path.join(library, 'agents-content');
  const target = path.join(f.home, '.agents', 'AGENTS.md');
  try {
    runOk(cwd, ['library', 'init'], f.env);
    fs.mkdirSync(source);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'Keep these instructions.\n');
    let result = run(cwd, ['agents', '--global'], f.env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing agents base template/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'Keep these instructions.\n');
    assert.equal(fs.existsSync(path.join(f.home, '.codex', 'AGENTS.md')), false);

    fs.writeFileSync(path.join(source, 'AGENTS.md'), '{{ include "missing.block.md" }}\n');
    result = run(cwd, ['agents', '--global'], f.env);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /missing fragment/);
    assert.equal(fs.readFileSync(target, 'utf8'), 'Keep these instructions.\n');

    runOk(cwd, ['agents', 'init'], f.env);
    const projectBefore = digest(path.join(cwd, 'AGENTS.md'));
    runOk(cwd, ['agents'], f.env);
    runOk(cwd, ['agents', '--check'], f.env);
    assert.deepEqual(digest(path.join(cwd, 'AGENTS.md')), projectBefore);
    assert.equal(fs.readFileSync(target, 'utf8'), 'Keep these instructions.\n');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('library instruction discovery rejects live and dangling source symlinks before writing', () => {
  for (const linked of ['agents-content', 'agents/AGENTS.md', 'agents/memory.block.md']) {
    for (const dangling of [false, true]) {
      const f = fixture();
      const cwd = repository(f.root);
      const library = path.join(f.home, 'skillshop-library');
      const target = path.join(f.home, '.agents', 'AGENTS.md');
      const outside = path.join(f.root, 'outside');
      try {
        runOk(cwd, ['library', 'init'], f.env);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, 'Keep destination.\n');
        const linkPath = path.join(library, linked);
        if (linked.includes('/')) {
          fs.mkdirSync(path.dirname(linkPath));
          if (linked.endsWith('memory.block.md')) {
            fs.writeFileSync(path.join(path.dirname(linkPath), 'AGENTS.md'), '{{ blocks }}\n');
          }
        }
        if (!dangling) {
          if (linked === 'agents-content') {
            fs.mkdirSync(outside);
            fs.writeFileSync(path.join(outside, 'AGENTS.md'), 'Outside policy.\n');
          } else {
            fs.writeFileSync(outside, 'Outside policy.\n');
          }
        }
        fs.symlinkSync(outside, linkPath);
        const result = run(cwd, ['agents', '--global'], f.env);
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /contains a symlink path component|resolves outside the project/);
        assert.equal(fs.readFileSync(target, 'utf8'), 'Keep destination.\n');
        assert.equal(fs.existsSync(path.join(f.home, '.copilot', 'copilot-instructions.md')), false);
      } finally {
        fs.rmSync(f.root, { recursive: true, force: true });
      }
    }
  }
});

test('library init creates the forkable default tree, preserves agent config and is safe to repeat', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const malformedLock = path.join(cwd, '.skillshop-lock');
  fs.writeFileSync(malformedLock, 'preserve the ignored lock cleanup state\n');
  const agentConfigPath = path.join(f.state, 'config.json');
  fs.mkdirSync(f.state, { recursive: true });
  fs.writeFileSync(agentConfigPath, '{"configVersion":1,"agents":["codex"]}\n');
  const agentConfigBefore = digest(agentConfigPath);
  const lockBefore = digest(malformedLock);
  const library = path.join(f.home, 'skillshop-library');

  try {
    runOk(cwd, ['library', 'init'], f.env);
    assert.ok(!fs.existsSync(path.join(library, 'package.json')));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(library, 'skillshop-library.json'), 'utf8')), {
      schemaVersion: 1,
      skillsDirectory: 'skills'
    });
    assert.ok(fs.existsSync(path.join(library, 'skills', 'example', 'references', 'example.md')));
    assert.equal(fs.statSync(path.join(library, 'skills', 'example', 'scripts', 'run.sh')).mode & 0o111, 0o111);
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.state, 'library-selection.json'), 'utf8')).root, library);
    assert.deepEqual(digest(agentConfigPath), agentConfigBefore);
    assert.deepEqual(digest(malformedLock), lockBefore);

    const readmePath = path.join(library, 'README.md');
    fs.appendFileSync(readmePath, '\nUser additions survive repeat init.\n');
    const skillPath = path.join(library, 'skills', 'example', 'SKILL.md');
    fs.appendFileSync(skillPath, '\nLocally edited source.\n');
    const readmeBefore = digest(readmePath);
    const skillBefore = digest(skillPath);
    runOk(cwd, ['library', 'init'], f.env);
    assert.deepEqual(digest(readmePath), readmeBefore);
    assert.deepEqual(digest(skillPath), skillBefore);
    assert.match(runOk(cwd, ['library', 'list'], f.env), /example: A starting point/);
    assert.deepEqual(digest(malformedLock), lockBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('library init populates an empty folder and adopts existing direct or configured skill layouts without moving them', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const empty = path.join(f.root, 'empty-library');
  fs.mkdirSync(empty);
  const direct = path.join(f.root, 'direct-library');
  fs.mkdirSync(direct);
  const directSkill = skill(direct, 'handmade', 'Keep my original source in place.\n');
  const original = digest(path.join(directSkill, 'SKILL.md'));
  const readme = path.join(direct, 'README.md');
  fs.writeFileSync(readme, 'User-authored readme.\n');
  const readmeBefore = digest(readme);
  const configured = path.join(f.root, 'configured-library');
  const customSkills = path.join(configured, 'hand-authored');
  fs.mkdirSync(customSkills, { recursive: true });
  skill(customSkills, 'nested-skill');
  fs.writeFileSync(path.join(configured, 'skillshop-library.json'), JSON.stringify({ schemaVersion: 1, skillsDirectory: 'hand-authored' }, null, 2));
  const configBefore = digest(path.join(configured, 'skillshop-library.json'));

  try {
    runOk(cwd, ['library', 'init', empty], f.env);
    assert.ok(fs.existsSync(path.join(empty, 'skills', 'example', 'SKILL.md')));
    runOk(cwd, ['library', 'init', direct], f.env);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(direct, 'skillshop-library.json'), 'utf8')), {
      schemaVersion: 1,
      skillsDirectory: '.'
    });
    assert.deepEqual(digest(path.join(directSkill, 'SKILL.md')), original);
    assert.deepEqual(digest(readme), readmeBefore);
    runOk(cwd, ['library', 'init', configured], f.env);
    assert.deepEqual(digest(path.join(configured, 'skillshop-library.json')), configBefore);
    assert.match(runOk(cwd, ['library', 'list'], f.env), /nested-skill: Personal nested-skill skill\./);
    assert.ok(!fs.existsSync(path.join(direct, 'skills', 'handmade')));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('invalid, ambiguous and symlinked library layouts fail before source or selection mutation', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const invalid = path.join(f.root, 'invalid-library');
  fs.mkdirSync(invalid);
  fs.writeFileSync(path.join(invalid, 'skillshop-library.json'), JSON.stringify({ schemaVersion: 1, skillsDirectory: '../outside' }));
  const invalidBefore = digest(path.join(invalid, 'skillshop-library.json'));
  const ambiguous = path.join(f.root, 'ambiguous-library');
  fs.mkdirSync(path.join(ambiguous, 'skills'), { recursive: true });
  skill(ambiguous, 'direct-skill');
  skill(path.join(ambiguous, 'skills'), 'nested-skill');
  const directBefore = digest(path.join(ambiguous, 'direct-skill', 'SKILL.md'));
  const nestedBefore = digest(path.join(ambiguous, 'skills', 'nested-skill', 'SKILL.md'));
  const outside = path.join(f.root, 'outside');
  fs.mkdirSync(outside);
  const linked = path.join(f.root, 'linked-library');
  fs.mkdirSync(linked);
  fs.symlinkSync(outside, path.join(linked, 'skills'), 'dir');
  const selectionPath = path.join(f.state, 'library-selection.json');

  try {
    for (const target of [invalid, ambiguous, linked]) {
      const result = run(cwd, ['library', 'init', target], f.env);
      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    }
    assert.deepEqual(digest(path.join(invalid, 'skillshop-library.json')), invalidBefore);
    assert.deepEqual(digest(path.join(ambiguous, 'direct-skill', 'SKILL.md')), directBefore);
    assert.deepEqual(digest(path.join(ambiguous, 'skills', 'nested-skill', 'SKILL.md')), nestedBefore);
    assert.ok(!fs.existsSync(selectionPath));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('personal installs preserve complete hidden trees and stay isolated from bundled installs', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.root, 'personal-library');
  const source = path.join(library, 'skills');
  const sourceSkill = skill(source, 'one-shot', 'Personal skill shadows the bundled name.\n');
  fs.mkdirSync(path.join(sourceSkill, 'references'), { recursive: true });
  fs.mkdirSync(path.join(sourceSkill, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(sourceSkill, '.hidden-reference'), 'Hidden asset\n');
  fs.writeFileSync(path.join(sourceSkill, 'references', 'guide.md'), 'Nested asset\n');
  const script = path.join(sourceSkill, 'scripts', 'run.sh');
  fs.writeFileSync(script, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.chmodSync(script, 0o755);
  const sourceManifestBefore = digest(path.join(sourceSkill, 'SKILL.md'));
  const stateHome = path.join(f.root, 'state');

  try {
    runOk(cwd, ['install', 'changelog'], f.env);
    const bundledTarget = path.join(cwd, '.agents', 'skills', 'changelog');
    const bundledSkillshopTarget = path.join(cwd, '.agents', 'skills', 'skillshop');
    fs.appendFileSync(path.join(bundledTarget, 'SKILL.md'), '\nUnrelated bundled local edit.\n');
    const bundledBefore = digest(path.join(bundledTarget, 'SKILL.md'));
    const bundledGuidanceBefore = digest(path.join(bundledSkillshopTarget, 'SKILL.md'));
    runOk(cwd, ['library', 'init', library], f.env);
    const output = runOk(cwd, ['install', 'one-shot'], f.env);
    assert.match(output, /one-shot@personal/);
    const installed = path.join(cwd, '.agents', 'skills', 'one-shot');
    assert.deepEqual(digest(path.join(installed, 'SKILL.md')), sourceManifestBefore);
    assert.equal(fs.readFileSync(path.join(installed, '.hidden-reference'), 'utf8'), 'Hidden asset\n');
    assert.equal(fs.readFileSync(path.join(installed, 'references', 'guide.md'), 'utf8'), 'Nested asset\n');
    assert.equal(fs.statSync(path.join(installed, 'scripts', 'run.sh')).mode & 0o111, 0o111);
    const lockPath = projectManifest(cwd);
    let lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.deepEqual(lock.skills['one-shot'].source, {
      kind: 'personal-library', root: library, skill: 'one-shot', skillDirectory: 'skills/one-shot'
    });
    assert.equal(lock.skills['one-shot'].version, undefined);

    const installedBefore = digest(path.join(installed, 'SKILL.md'));
    const listing = runOk(cwd, ['list'], f.env);
    assert.match(listing, /one-shot/);
    assert.doesNotMatch(listing, /changelog@|skillshop@/);
    assert.deepEqual(digest(path.join(bundledTarget, 'SKILL.md')), bundledBefore);
    assert.ok(fs.existsSync(path.join(bundledSkillshopTarget, 'SKILL.md')));
    assert.deepEqual(digest(path.join(installed, 'SKILL.md')), installedBefore);
    runOk(cwd, ['update', 'one-shot'], f.env);
    assert.deepEqual(digest(path.join(installed, 'SKILL.md')), sourceManifestBefore);
    assert.deepEqual(digest(path.join(sourceSkill, 'SKILL.md')), sourceManifestBefore);
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.equal(lock.skills['one-shot'].source.root, library);
    assert.deepEqual(digest(path.join(bundledSkillshopTarget, 'SKILL.md')), bundledGuidanceBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('invalid saved library selection keeps named install and list isolated from legacy reconciliation', () => {
  const f = fixture();
  const cwd = repository(f.root);
  try {
    runOk(cwd, ['install', 'changelog'], f.env);
    const target = path.join(cwd, '.agents', 'skills', 'changelog', 'SKILL.md');
    const lockPath = projectManifest(cwd);
    fs.appendFileSync(target, '\nUser edit that legacy reconciliation would replace.\n');
    const selectionPath = path.join(f.state, 'library-selection.json');
    const malformedLibrary = path.join(f.root, 'malformed-selected-library');
    fs.mkdirSync(malformedLibrary);
    fs.writeFileSync(path.join(malformedLibrary, 'skillshop-library.json'), '{malformed library config');
    const realLibrary = path.join(f.root, 'real-selected-library');
    fs.mkdirSync(realLibrary);
    const symlinkLibrary = path.join(f.root, 'symlink-selected-library');
    fs.symlinkSync(realLibrary, symlinkLibrary, 'dir');
    const invalidSelections = [
      { contents: JSON.stringify({ selectionVersion: 1, root: path.join(f.root, 'missing-selected-library') }), message: /personal library directory does not exist/ },
      { contents: JSON.stringify({ selectionVersion: 1, root: malformedLibrary }), message: /cannot parse .*skillshop-library\.json/ },
      { contents: JSON.stringify({ selectionVersion: 1, root: symlinkLibrary }), message: /library root is not a regular directory/ },
      { contents: '{malformed selection', message: /cannot parse .*library-selection\.json/ },
      { danglingTarget: path.join(f.root, 'outside-missing-selection.json'), message: /library-selection\.json must be a regular file/ }
    ];
    for (const invalid of invalidSelections) {
      fs.rmSync(selectionPath, { force: true });
      if (invalid.danglingTarget) fs.symlinkSync(invalid.danglingTarget, selectionPath);
      else fs.writeFileSync(selectionPath, invalid.contents);
      for (const args of [['list'], ['install', 'changelog']]) {
        const outputBefore = digest(target);
        const lockBefore = digest(lockPath);
        const result = run(cwd, args, f.env);
        assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
        assert.match(result.stderr, invalid.message);
        assert.deepEqual(digest(target), outputBefore);
        assert.deepEqual(digest(lockPath), lockBefore);
      }
    }
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('global personal install records source, preflights every target and rejects origin changes', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const firstLibrary = path.join(f.root, 'library-a');
  const secondLibrary = path.join(f.root, 'library-b');
  const firstSource = skill(path.join(firstLibrary, 'skills'), 'one-shot', 'Library A source.\n');
  const recordedBundleName = skill(path.join(firstLibrary, 'skills'), 'changelog', 'Personal changelog source must not fall back to the bundled name.\n');
  const secondSource = skill(path.join(secondLibrary, 'skills'), 'one-shot', 'Library B source.\n');
  const configPath = path.join(f.state, 'config.json');
  fs.mkdirSync(f.state, { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify({ configVersion: 1, agents: ['codex', 'copilot'] }));
  const managedTarget = path.join(f.home, '.agents', 'skills', 'one-shot');
  const collisionTarget = path.join(f.home, '.copilot', 'skills', 'one-shot');
  fs.mkdirSync(collisionTarget, { recursive: true });
  fs.writeFileSync(path.join(collisionTarget, 'user.txt'), 'Do not replace this.\n');
  const collisionBefore = digest(path.join(collisionTarget, 'user.txt'));

  try {
    runOk(cwd, ['library', 'init', firstLibrary], f.env);
    const collision = run(cwd, ['install', 'one-shot', '--global'], f.env);
    assert.equal(collision.status, 1);
    assert.ok(!fs.existsSync(managedTarget));
    assert.deepEqual(digest(path.join(collisionTarget, 'user.txt')), collisionBefore);
    fs.rmSync(collisionTarget, { recursive: true, force: true });

    runOk(cwd, ['install', 'one-shot', '--global'], f.env);
    runOk(cwd, ['install', 'changelog', '--global'], f.env);
    const globalManifestPath = globalManifest(f.home);
    const globalState = readGlobalState(f.home);
    assert.equal(globalState.skills['one-shot'].copies[managedTarget].source.root, firstLibrary);
    const changelogTarget = path.join(f.home, '.agents', 'skills', 'changelog');
    assert.equal(globalState.skills.changelog.copies[changelogTarget].source.root, firstLibrary);
    const managedBefore = digest(path.join(managedTarget, 'SKILL.md'));
    runOk(cwd, ['list'], f.env);
    assert.deepEqual(digest(path.join(managedTarget, 'SKILL.md')), managedBefore);

    runOk(cwd, ['library', 'init', secondLibrary], f.env);
    const changelogBefore = digest(path.join(changelogTarget, 'SKILL.md'));
    runOk(cwd, ['install', 'changelog', '--global'], f.env);
    assert.deepEqual(digest(path.join(changelogTarget, 'SKILL.md')), changelogBefore);
    assert.deepEqual(digest(path.join(recordedBundleName, 'SKILL.md')), changelogBefore);
    const changedOrigin = run(cwd, ['install', 'one-shot', '--global'], f.env);
    assert.equal(changedOrigin.status, 1);
    assert.match(changedOrigin.stderr, /different personal library/);
    assert.deepEqual(digest(path.join(managedTarget, 'SKILL.md')), managedBefore);
    assert.deepEqual(digest(path.join(firstSource, 'SKILL.md')), managedBefore);
    assert.ok(fs.existsSync(path.join(secondSource, 'SKILL.md')));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('dangling personal source links never fall back to bundled skills or mutate installs', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.root, 'personal-library');
  const sourceRoot = path.join(library, 'skills');
  const sourceSkill = skill(sourceRoot, 'changelog', 'Personal changelog source.\n');
  const projectLock = path.join(cwd, '.skillshop-lock');
  const globalManifest = path.join(f.state, 'global-skills.json');
  const localTarget = path.join(cwd, '.agents', 'skills', 'changelog');
  const globalTarget = path.join(f.home, '.agents', 'skills', 'changelog');
  const danglingDirectoryTarget = path.join(f.root, 'missing-skill-directory');
  const danglingManifestTarget = path.join(f.root, 'missing-skill-manifest');

  try {
    runOk(cwd, ['library', 'init', library], f.env);
    const emptyManifest = `${JSON.stringify({ lockfileVersion: 2, registry: 'local', skills: {} }, null, 2)}\n`;
    fs.writeFileSync(projectLock, emptyManifest);
    fs.mkdirSync(f.state, { recursive: true });
    fs.writeFileSync(globalManifest, emptyManifest);
    const projectLockBefore = digest(projectLock);
    const globalManifestBefore = digest(globalManifest);

    fs.rmSync(sourceSkill, { recursive: true });
    fs.symlinkSync(danglingDirectoryTarget, sourceSkill, 'dir');
    for (const args of [['install', 'changelog'], ['install', 'changelog', '--global']]) {
      const result = run(cwd, args, f.env);
      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, /symlink/);
    }
    assert.ok(!fs.existsSync(localTarget));
    assert.ok(!fs.existsSync(globalTarget));
    assert.deepEqual(digest(projectLock), projectLockBefore);
    assert.deepEqual(digest(globalManifest), globalManifestBefore);
    assert.ok(fs.lstatSync(sourceSkill).isSymbolicLink());

    fs.unlinkSync(sourceSkill);
    const replacement = skill(sourceRoot, 'changelog', 'Another personal changelog source.\n');
    const manifest = path.join(replacement, 'SKILL.md');
    fs.unlinkSync(manifest);
    fs.symlinkSync(danglingManifestTarget, manifest);
    const list = run(cwd, ['library', 'list'], f.env);
    assert.equal(list.status, 1, `${list.stdout}\n${list.stderr}`);
    assert.match(list.stderr, /symlink/);
    for (const args of [['install', 'changelog'], ['install', 'changelog', '--global']]) {
      const result = run(cwd, args, f.env);
      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, /symlink/);
    }
    assert.ok(!fs.existsSync(localTarget));
    assert.ok(!fs.existsSync(globalTarget));
    assert.deepEqual(digest(projectLock), projectLockBefore);
    assert.deepEqual(digest(globalManifest), globalManifestBefore);
    assert.ok(fs.lstatSync(manifest).isSymbolicLink());
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('personal installation rejects source-target overlap and symlinked skill assets without mutation', () => {
  const f = fixture();
  const cwd = repository(f.root);
  const library = path.join(f.home, '.agents', 'skills');
  const source = skill(library, 'overlap', 'The source must stay intact.\n');
  const sourceBefore = digest(path.join(source, 'SKILL.md'));
  const symlinkLibrary = path.join(f.root, 'symlink-library');
  const unsafe = skill(path.join(symlinkLibrary, 'skills'), 'unsafe');
  const external = path.join(f.root, 'external.txt');
  fs.writeFileSync(external, 'external\n');

  try {
    fs.writeFileSync(path.join(library, 'skillshop-library.json'), JSON.stringify({ schemaVersion: 1, skillsDirectory: '.' }));
    runOk(cwd, ['library', 'init', library], f.env);
    const overlap = run(cwd, ['install', 'overlap', '--global'], f.env);
    assert.equal(overlap.status, 1);
    assert.match(overlap.stderr, /overlaps personal source directory/);
    assert.deepEqual(digest(path.join(source, 'SKILL.md')), sourceBefore);

    runOk(cwd, ['library', 'init', symlinkLibrary], f.env);
    fs.symlinkSync(external, path.join(unsafe, 'escape.txt'));
    const unsafeBefore = digest(path.join(unsafe, 'SKILL.md'));
    const rejected = run(cwd, ['install', 'unsafe'], f.env);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /symlink/);
    assert.ok(!fs.existsSync(path.join(cwd, '.agents', 'skills', 'unsafe')));
    assert.deepEqual(digest(path.join(unsafe, 'SKILL.md')), unsafeBefore);
    assert.equal(fs.readFileSync(external, 'utf8'), 'external\n');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('download backup cleanup failures do not roll back the committed skill', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-download-cleanup-'));
  const library = path.join(root, 'library');
  const skills = path.join(library, 'skills');
  const target = skill(skills, 'example', 'Old personal source.\n');
  const stagedRoot = path.join(root, 'staged');
  const staged = skill(stagedRoot, 'example', 'New downloaded source.\n');
  fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  const originsPath = path.join(library, 'skillshop-library-sources.json');
  fs.writeFileSync(originsPath, `${JSON.stringify({ schemaVersion: 1, skills: { example: {
    repository: 'https://github.com/alice/skillshop-library.git', commit: 'a'.repeat(40)
  } } }, null, 2)}\n`);
  const origin = { repository: 'https://github.com/alice/skillshop-library.git', commit: 'b'.repeat(40) };
  const originalRm = fs.rmSync;
  let injected = false;

  try {
    fs.rmSync = function patchedRmSync(filePath, options) {
      if (!injected && path.basename(String(filePath)) === 'previous-sources.json') {
        injected = true;
        const error = new Error('injected provenance backup cleanup failure');
        error.code = 'EIO';
        throw error;
      }
      return originalRm.call(this, filePath, options);
    };
    assert.doesNotThrow(() => commitDownloadedPersonalSkill(library, skills, 'example', staged, origin, { force: true }));
  } finally {
    fs.rmSync = originalRm;
  }

  try {
    assert.equal(injected, true);
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8').includes('New downloaded source.'), true);
    assert.equal(JSON.parse(fs.readFileSync(originsPath, 'utf8')).skills.example.commit, origin.commit);
    assert.deepEqual(fs.readdirSync(library).filter((entry) => entry.startsWith('.skillshop-download-')), []);
  } finally {
    originalRm(root, { recursive: true, force: true });
  }
});
