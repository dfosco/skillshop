import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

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
        assert.equal(readLock(root).skills.changelog.path, `${expectedDirectory}/skills/changelog`);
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
      fs.readFileSync(path.join(repositoryRoot, 'changelog', 'SKILL.md'), 'utf8')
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
      fs.readFileSync(path.join(repositoryRoot, 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(
      fs.readFileSync(skillzManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'skillz', 'SKILL.md'), 'utf8')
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
      fs.readFileSync(path.join(repositoryRoot, 'changelog', 'SKILL.md'), 'utf8')
    );
    assert.equal(
      fs.readFileSync(secondManifest, 'utf8'),
      fs.readFileSync(path.join(repositoryRoot, 'one-shot', 'SKILL.md'), 'utf8')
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
    'interface-craft',
    'loopz',
    'one-shot',
    'release',
    'shadow-clone',
    'ship',
    'shots',
    'skillz',
    'vitest',
    'workleaf',
    'worktree'
  ]) {
    assert.match(output, new RegExp(`^${name}@.+ — .+$`, 'm'));
  }
});
