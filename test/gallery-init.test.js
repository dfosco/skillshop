import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initPersonalLibrary } from '../src/personal-library.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const template = fileURLToPath(new URL('../templates/skillshop-library', import.meta.url));
const fixtures = () => fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-gallery-init-'));
const run = (root, args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, SKILLSHOP_HOME: path.join(root, 'state'), HOME: root } });

test('site is opt-in, can be added later, and never overwrites customized site files', () => {
  const root = fixtures();
  try {
    const lib = path.join(root, 'library');
    let result = run(root, ['library', 'init', lib]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!fs.existsSync(path.join(lib, 'site')));
    result = run(root, ['library', 'init', lib, '--site']);
    assert.equal(result.status, 0, result.stderr);
    const config = path.join(lib, 'site', 'gallery.config.json');
    assert.ok(fs.existsSync(config));
    assert.ok(fs.existsSync(path.join(lib, 'site', 'package-lock.json')));
    assert.ok(fs.existsSync(path.join(lib, 'site', '.gitignore')));
    assert.ok(fs.existsSync(path.join(lib, '.github', 'workflows', 'skillshop-pages.yml')));
    fs.writeFileSync(config, '{"title":"My gallery"}');
    result = run(root, ['library', 'init', lib, '--site']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(config, 'utf8'), '{"title":"My gallery"}');
    result = run(root, ['library', 'init', lib, '--no-site']);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(config));
    assert.notEqual(run(root, ['library', 'list', '--site']).status, 0);
    assert.notEqual(run(root, ['library', 'init', lib, '--site', '--no-site']).status, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('gallery initialization refuses unrelated or symlinked site destinations', () => {
  const root = fixtures();
  try {
    const lib = path.join(root, 'library');
    fs.mkdirSync(path.join(lib, 'site'), { recursive: true });
    fs.writeFileSync(path.join(lib, 'site', 'custom.txt'), 'preserve');
    assert.throws(() => initPersonalLibrary(lib, path.join(root, 'state'), template, { includeSite: true }), /already exists/);
    assert.equal(fs.readFileSync(path.join(lib, 'site', 'custom.txt'), 'utf8'), 'preserve');
    assert.ok(!fs.existsSync(path.join(lib, 'skillshop-library.json')));
    fs.rmSync(path.join(lib, 'site'), { recursive: true });
    const outside = path.join(root, 'outside');
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(lib, 'site'), 'dir');
    assert.throws(() => initPersonalLibrary(lib, path.join(root, 'state'), template, { includeSite: true }), /symlink/);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('gallery respects custom source directories and empty library initialization', () => {
  const root = fixtures();
  try {
    const library = path.join(root, 'library');
    fs.mkdirSync(path.join(library, 'my-skills'), {recursive:true});
    const config = '{"schemaVersion":1,"skillsDirectory":"my-skills"}';
    fs.writeFileSync(path.join(library, 'skillshop-library.json'), config);
    const result = run(root, ['library', 'init', library, '--site']);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(path.join(library,'skillshop-library.json'),'utf8'), config);
    assert.ok(fs.existsSync(path.join(library,'site','package.json')));
    assert.deepEqual(fs.readdirSync(path.join(library,'my-skills')), []);
  } finally { fs.rmSync(root, {recursive:true,force:true}); }
});
