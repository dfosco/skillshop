import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { exportSkill, reexportSkill, unexportSkill } from '../src/export.js';
import { importSkill, loadSkillLibrary, resolveSkill } from '../src/import.js';
import {
  buildSkillLibrary,
  initSkillLibrary,
  readSkillLibrary,
  resolveLocalSkill,
  validateSkillLibrary,
} from '../src/library.js';

function createRepository(name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-explicit-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
    name,
    type: 'module',
    files: ['src/'],
  }, null, 2));
  return root;
}

function addSkill(root, name) {
  const directory = path.join(root, '.agents', 'skills', name);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${name} test skill\n---\n\n# ${name}\n`,
  );
  return directory;
}

test('skills in .agents/skills are private until explicitly exported', async () => {
  const root = createRepository('@fixture/explicit-exports');
  try {
    addSkill(root, 'shared');
    addSkill(root, 'private');

    // A repository full of valid SKILL.md files is not automatically a library.
    assert.throws(() => validateSkillLibrary(root), /No skillshop.library.json/);
    initSkillLibrary(root);
    assert.deepEqual(readSkillLibrary(root, { required: true }).exports, {});
    assert.equal(buildSkillLibrary(root).skills.length, 0);
    assert.deepEqual(Object.keys((await loadSkillLibrary(root)).skills), []);
    await assert.rejects(
      () => resolveSkill({ library: root, specifier: 'skill:shared' }),
      /not exported/,
    );

    // Only named exports enter the generated manifest and managed package files.
    exportSkill({ root, specifier: 'skill:shared', source: './.agents/skills/shared' });
    const declared = readSkillLibrary(root, { required: true });
    assert.deepEqual(declared.exports, {
      'skill:shared': './.agents/skills/shared',
    });
    assert.deepEqual(Object.keys((await loadSkillLibrary(root)).skills), ['skill:shared']);
    assert.throws(() => resolveLocalSkill(root, 'skill:private'), /not exported/);
    const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
    const isolatedHome = path.join(root, '.test-home');
    fs.mkdirSync(isolatedHome, { recursive: true });
    const listed = execFileSync(process.execPath, [cli, 'build'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, HOME: isolatedHome, SKILLSHOP_HOME: path.join(isolatedHome, '.skillshop') },
    });
    assert.match(listed, /Built @fixture\/explicit-exports: 1 skill\(s\)/);
    assert.ok((await resolveSkill({ library: root, specifier: 'skill:shared' })).manifestPath.endsWith('SKILL.md'));
    await assert.rejects(
      () => resolveSkill({ library: root, specifier: 'skill:private' }),
      /not exported/,
    );
    await assert.rejects(
      () => importSkill({ library: root, specifier: 'skill:private', targetDir: './imported-private' }),
      /not exported/,
    );
    assert.equal(fs.existsSync(path.join(root, 'imported-private')), false);
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.ok(pkg.files.includes('.agents/skills/shared'));
    assert.ok(!pkg.files.includes('.agents/skills/private'));
    assert.ok(!pkg.files.includes('.agents/skills'));

    // Revoking an export leaves the local skill intact but blocks new imports.
    assert.equal(unexportSkill({ root, specifier: 'skill:shared' }), true);
    assert.deepEqual(Object.keys((await loadSkillLibrary(root)).skills), []);
    await assert.rejects(
      () => resolveSkill({ library: root, specifier: 'skill:shared' }),
      /not exported/,
    );
    assert.ok(fs.existsSync(path.join(root, '.agents/skills/shared/SKILL.md')));
    assert.ok(fs.existsSync(path.join(root, '.agents/skills/private/SKILL.md')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('aggregator libraries re-export only named upstream skills', async () => {
  const upstream = createRepository('@fixture/upstream-skills');
  const aggregate = createRepository('@fixture/aggregate-skills');
  try {
    addSkill(upstream, 'public');
    addSkill(upstream, 'internal');
    exportSkill({ root: upstream, specifier: 'skill:public', source: './.agents/skills/public' });
    exportSkill({ root: upstream, specifier: 'skill:internal', source: './.agents/skills/internal' });

    const pkgPath = path.join(aggregate, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.dependencies = { '@fixture/upstream-skills': '1.0.0' };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    const scoped = path.join(aggregate, 'node_modules', '@fixture');
    fs.mkdirSync(scoped, { recursive: true });
    fs.symlinkSync(upstream, path.join(scoped, 'upstream-skills'), 'dir');

    reexportSkill({
      root: aggregate,
      specifier: 'skill:public',
      from: '@fixture/upstream-skills',
    });

    assert.deepEqual(Object.keys((await loadSkillLibrary(aggregate)).skills), ['skill:public']);
    assert.ok((await resolveSkill({ library: aggregate, specifier: 'skill:public' })).manifestPath.endsWith('SKILL.md'));
    await assert.rejects(
      () => resolveSkill({ library: aggregate, specifier: 'skill:internal' }),
      /not exported/,
    );
  } finally {
    fs.rmSync(upstream, { recursive: true, force: true });
    fs.rmSync(aggregate, { recursive: true, force: true });
  }
});
