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

function run(root, args) {
  return execFileSync(process.execPath, [cliPath, ...args], {
    cwd: root,
    encoding: 'utf8'
  });
}

function readLock(root) {
  return JSON.parse(fs.readFileSync(path.join(root, '.skillz-lock'), 'utf8'));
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

test('every listed registry skill has author and version metadata', () => {
  const output = run(repositoryRoot, ['list']);
  for (const name of [
    'architecture-scanner',
    'change-review',
    'changelog',
    'clips',
    'design-system-catalog',
    'interface-craft',
    'loop',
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
