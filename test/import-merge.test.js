import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { exportSkill, unexportSkill } from '../src/export.js';
import { importSkill, resolveSkill } from '../src/import.js';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-copy-import-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@test/copy-library', type: 'module', files: [] }));
  const source = path.join(root, '.agents', 'skills', 'demo');
  fs.mkdirSync(path.join(source, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(source, 'SKILL.md'), '# Demo v1\n');
  fs.writeFileSync(path.join(source, 'agents', 'openai.yaml'), 'name: Demo\n');
  return { root, source };
}

test('merge import updates source-owned files while retaining local extras', async () => {
  const { root, source } = fixture();
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-copy-consumer-'));
  try {
    exportSkill({ root, specifier: 'skill:demo', source: './.agents/skills/demo' });
    const target = path.join(consumer, '.agents', 'skills', 'demo');
    await importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: '.agents/skills/demo' });
    fs.rmSync(path.join(target, 'SKILL.md'));
    fs.rmSync(path.join(target, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(target, 'my-notes.md'), 'keep my local notes\n');

    const first = await importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: '.agents/skills/demo', merge: true });
    assert.equal(first.installed, true);
    assert.equal(first.updated, false);
    assert.equal(first.addedFiles, 2);
    assert.equal(fs.readFileSync(path.join(target, 'my-notes.md'), 'utf8'), 'keep my local notes\n');

    const second = await importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: '.agents/skills/demo', merge: true });
    assert.equal(second.installed, false);
    assert.equal(second.updated, false);

    fs.writeFileSync(path.join(target, 'SKILL.md'), '# Local stale\n');
    const updated = await importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: '.agents/skills/demo', merge: true });
    assert.equal(updated.installed, false);
    assert.equal(updated.updated, true);
    assert.equal(updated.updatedFiles, 1);
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v1\n');
    assert.equal(fs.readFileSync(path.join(target, 'my-notes.md'), 'utf8'), 'keep my local notes\n');

    // Imports are independent snapshots, not live references.
    unexportSkill({ root, specifier: 'skill:demo' });
    await assert.rejects(() => resolveSkill({ library: root, specifier: 'skill:demo' }), /not exported/);
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v1\n');
    fs.writeFileSync(path.join(source, 'SKILL.md'), '# Demo v2\n');
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v1\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(consumer, { recursive: true, force: true });
  }
});

test('merge refuses symlink destinations rather than writing outside target', async (t) => {
  const { root } = fixture();
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-copy-symlink-'));
  try {
    exportSkill({ root, specifier: 'skill:demo', source: './.agents/skills/demo' });
    const target = path.join(consumer, 'skills', 'demo');
    await importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: 'skills/demo' });
    fs.rmSync(path.join(target, 'SKILL.md'));
    const external = path.join(consumer, 'external.md');
    fs.writeFileSync(external, 'unchanged\n');
    try { fs.symlinkSync(external, path.join(target, 'SKILL.md')); }
    catch (error) {
      if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('Symlinks not available on this filesystem');
      throw error;
    }
    await assert.rejects(
      () => importSkill({ library: root, specifier: 'skill:demo', cwd: consumer, targetDir: 'skills/demo', merge: true }),
      /symbolic link/,
    );
    assert.equal(fs.readFileSync(external, 'utf8'), 'unchanged\n');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(consumer, { recursive: true, force: true });
  }
});

test('invalid SKILL.md directories and nested ignore rules cannot be exported', () => {
  for (const invalid of ['directory', 'nested-ignore', 'parent-ignore']) {
    const { root, source } = fixture();
    try {
      if (invalid === 'directory') {
        fs.rmSync(path.join(source, 'SKILL.md'));
        fs.mkdirSync(path.join(source, 'SKILL.md'));
      }
      if (invalid === 'nested-ignore') fs.writeFileSync(path.join(source, '.npmignore'), 'SKILL.md\n');
      if (invalid === 'parent-ignore') fs.writeFileSync(path.join(root, '.agents', 'skills', '.gitignore'), '*/SKILL.md\n');
      assert.throws(
        () => exportSkill({ root, specifier: 'skill:demo', source: './.agents/skills/demo' }),
        /regular SKILL.md|nested ignore|npm\/git ignore/,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});
