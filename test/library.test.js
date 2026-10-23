import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportSkill, reexportSkill, unexportSkill } from '../src/export.js';
import { importSkill, resolveSkill } from '../src/import.js';
import { buildSkillLibrary, readSkillLibrary, validateSkillLibrary } from '../src/library.js';
import { normalizeSkillSpecifier, parseLibrarySkillReference } from '../src/specifier.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'src', 'cli.js');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-v2-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@fixture/library', type: 'module', files: ['src/'] }, null, 2));
  const skill = path.join(dir, 'skills', 'demo');
  fs.mkdirSync(path.join(skill, 'agents'), { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: demo\ndescription: Demo\nmetadata:\n  author: Test\n  version: "1"\n---\n\n# Demo\n');
  fs.writeFileSync(path.join(skill, 'agents', 'openai.yaml'), 'interface:\n  display_name: Demo\n');
  return dir;
}

test('uses skill:name as the canonical portable identifier', () => {
  assert.equal(normalizeSkillSpecifier('skill:demo'), 'skill:demo');
  for (const bad of ['demo', 'skill:', 'skill:Bad Name', '../skill:demo']) assert.throws(() => normalizeSkillSpecifier(bad));
  assert.deepEqual(parseLibrarySkillReference('@fixture/library:demo'), {
    library: '@fixture/library', specifier: 'skill:demo', name: 'demo',
  });
  for (const bad of ['library:', ':demo', 'library:Bad Name']) assert.throws(() => parseLibrarySkillReference(bad));
});

test('exports, validates, and builds a package skill library', () => {
  const dir = fixture();
  try {
    const exported = exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    assert.equal(exported.specifier, 'skill:demo');
    assert.equal(readSkillLibrary(dir, { required: true }).exports['skill:demo'], './skills/demo');
    assert.equal(validateSkillLibrary(dir).skills.length, 1);
    const built = buildSkillLibrary(dir);
    assert.equal(built.packageName, '@fixture/library');
    assert.ok(fs.existsSync(path.join(dir, 'skillshop.manifest.mjs')));
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json')));
    assert.equal(pkg.exports['./skillshop'], './skillshop.manifest.mjs');
    assert.ok(pkg.files.includes('skillshop.manifest.mjs'));
    assert.ok(pkg.files.includes('skills/demo'));
    assert.equal(unexportSkill({ root: dir, specifier: 'skill:demo' }), true);
    assert.deepEqual(readSkillLibrary(dir, { required: true }).exports, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('resolves and imports a complete skill component from a local library package', async () => {
  const dir = fixture();
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-consumer-'));
  try {
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const resolved = await resolveSkill({ library: dir, specifier: 'skill:demo', cwd: consumer });
    assert.equal(resolved.packageName, '@fixture/library');
    assert.ok(resolved.manifestPath.endsWith(path.join('skills', 'demo', 'SKILL.md')));
    const imported = await importSkill({ library: dir, specifier: 'skill:demo', targetDir: '.agents/skills/demo', cwd: consumer });
    assert.ok(fs.existsSync(imported.manifestPath));
    assert.equal(fs.readFileSync(path.join(consumer, '.agents', 'skills', 'demo', 'SKILL.md'), 'utf8'), fs.readFileSync(path.join(dir, 'skills', 'demo', 'SKILL.md'), 'utf8'));
    assert.ok(fs.existsSync(path.join(consumer, '.agents', 'skills', 'demo', 'agents', 'openai.yaml')));
    await assert.rejects(() => importSkill({ library: dir, specifier: 'skill:demo', targetDir: '.agents/skills/demo', cwd: consumer }), /Target already exists/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(consumer, { recursive: true, force: true });
  }
});

test('short library:skill reference imports to the default project directory', async () => {
  const dir = fixture();
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-short-import-'));
  try {
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const reference = `${dir}:demo`;
    const resolved = await resolveSkill({ reference, cwd: consumer });
    assert.equal(resolved.name, 'demo');
    const imported = await importSkill({ reference, cwd: consumer });
    assert.equal(imported.targetDir, path.join(consumer, '.agents', 'skills', 'demo'));
    assert.ok(fs.existsSync(path.join(imported.targetDir, 'agents', 'openai.yaml')));
    await assert.rejects(() => importSkill({ reference, cwd: consumer }), /Target already exists/);
    fs.writeFileSync(path.join(imported.targetDir, 'local.md'), 'local edit');
    await importSkill({ reference, cwd: consumer, overwrite: true });
    assert.equal(fs.existsSync(path.join(imported.targetDir, 'local.md')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(consumer, { recursive: true, force: true });
  }
});

test('rejects exported sources outside the package', () => {
  const dir = fixture();
  try {
    assert.throws(() => exportSkill({ root: dir, specifier: 'skill:bad', source: '../outside' }), /inside the library package/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI builds and consumes skill:name exports', () => {
  const dir = fixture();
  const consumer = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-cli-consumer-'));
  const cliEnv = { ...process.env, HOME: consumer, SKILLSHOP_HOME: path.join(consumer, '.skillshop') };
  const cliRun = (args, options = {}) => execFileSync(process.execPath, [cli, ...args], { cwd: dir, env: cliEnv, ...options });
  try {
    cliRun(['export', 'skill:demo', './skills/demo']);
    cliRun(['build']);
    assert.match(cliRun(['validate'], { encoding: 'utf8' }), /Valid @fixture\/library: 1 skill/);
    const reference = `${dir}:demo`;
    const resolved = execFileSync(process.execPath, [cli, 'resolve', reference], { cwd: consumer, env: cliEnv, encoding: 'utf8' });
    assert.match(resolved, /"name": "demo"/);
    const scoped = path.join(consumer, 'node_modules', '@fixture');
    fs.mkdirSync(scoped, { recursive: true });
    fs.symlinkSync(dir, path.join(scoped, 'library'), 'dir');
    const packageResolved = execFileSync(process.execPath, [cli, 'resolve', '@fixture/library:demo'], { cwd: consumer, env: cliEnv, encoding: 'utf8' });
    assert.match(packageResolved, /"packageName": "@fixture\/library"/);
    const imported = execFileSync(process.execPath, [cli, 'import', reference], { cwd: consumer, env: cliEnv, encoding: 'utf8' });
    assert.match(imported, /skill:demo/);
    assert.ok(fs.existsSync(path.join(consumer, '.agents', 'skills', 'demo', 'SKILL.md')));
    const again = spawnSync(process.execPath, [cli, 'import', reference], { cwd: consumer, encoding: 'utf8', env: cliEnv });
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /Target already exists/);
    execFileSync(process.execPath, [cli, 'import', reference, '--force'], { cwd: consumer, env: cliEnv });
    const bad = spawnSync(process.execPath, [cli, 'export', 'demo', './skills/demo'], { cwd: dir, encoding: 'utf8', env: cliEnv });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /Expected skill:<name>/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(consumer, { recursive: true, force: true });
  }
});

test('short import --global replaces the named user skill', () => {
  const dir = fixture();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-short-global-'));
  try {
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const reference = `${dir}:demo`;
    const target = path.join(home, '.agents', 'skills', 'demo');
    const env = { ...process.env, HOME: home };
    execFileSync(process.execPath, [cli, 'import', reference, '--global'], { cwd: home, env });
    assert.ok(fs.existsSync(path.join(target, 'SKILL.md')));
    fs.writeFileSync(path.join(target, 'local.md'), 'local edit');
    execFileSync(process.execPath, [cli, 'import', reference, '--global'], { cwd: home, env });
    assert.equal(fs.existsSync(path.join(target, 'local.md')), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  }
});


test('re-exports skills from another library without copying their source', async () => {
  const upstream = fixture();
  const aggregate = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-aggregate-'));
  try {
    exportSkill({ root: upstream, specifier: 'skill:demo', source: './skills/demo' });
    fs.writeFileSync(path.join(aggregate, 'package.json'), JSON.stringify({
      name: '@fixture/aggregate', type: 'module', dependencies: { '@fixture/library': 'file:../library' }, files: []
    }, null, 2));
    const scoped = path.join(aggregate, 'node_modules', '@fixture');
    fs.mkdirSync(scoped, { recursive: true });
    fs.symlinkSync(upstream, path.join(scoped, 'library'), 'dir');
    reexportSkill({ root: aggregate, specifier: 'skill:demo', from: '@fixture/library' });
    const resolved = await resolveSkill({ library: aggregate, specifier: 'skill:demo' });
    assert.equal(resolved.packageName, '@fixture/aggregate');
    assert.equal(
      fs.readFileSync(resolved.manifestPath, 'utf8'),
      fs.readFileSync(path.join(upstream, 'skills', 'demo', 'SKILL.md'), 'utf8'),
    );
    assert.equal(fs.existsSync(path.join(aggregate, 'skills', 'demo')), false);
  } finally {
    fs.rmSync(upstream, { recursive: true, force: true });
    fs.rmSync(aggregate, { recursive: true, force: true });
  }
});


test('preserves root package exports while adding the Skillshop subpath', () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    pkg.exports = './src/index.js';
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const built = JSON.parse(fs.readFileSync(pkgPath));
    assert.equal(built.exports['.'], './src/index.js');
    assert.equal(built.exports['./skillshop'], './skillshop.manifest.mjs');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('failed exports do not corrupt the library source manifest', () => {
  const dir = fixture();
  try {
    fs.writeFileSync(path.join(dir, 'skillshop.library.json'), JSON.stringify({ schemaVersion: 1, exports: {} }, null, 2));
    assert.throws(() => exportSkill({ root: dir, specifier: 'skill:bad', source: '../outside' }));
    assert.deepEqual(readSkillLibrary(dir, { required: true }).exports, {});
    assert.throws(() => reexportSkill({ root: dir, specifier: 'skill:upstream', from: '@missing/pkg' }));
    assert.deepEqual(readSkillLibrary(dir, { required: true }).exports, {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('rejects symlinks that escape directly to the package parent', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-parent-'));
  const dir = path.join(parent, 'library');
  try {
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@fixture/escape', type: 'module' }));
    fs.writeFileSync(path.join(parent, 'SKILL.md'), '# outside\n');
    fs.mkdirSync(path.join(dir, 'skills'));
    fs.symlinkSync(parent, path.join(dir, 'skills', 'escape'), 'dir');
    assert.throws(() => exportSkill({ root: dir, specifier: 'skill:escape', source: './skills/escape' }), /escapes the library package/);
  } finally { fs.rmSync(parent, { recursive: true, force: true }); }
});

test('generated manifest works for CommonJS producer packages', async () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    delete pkg.type;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    assert.ok(fs.existsSync(path.join(dir, 'skillshop.manifest.mjs')));
    const resolved = await resolveSkill({ library: dir, specifier: 'skill:demo' });
    assert.ok(resolved.manifestPath.endsWith('SKILL.md'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('re-export sources cannot be optional dependencies', () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    pkg.optionalDependencies = { '@fixture/upstream': '1.0.0' };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    assert.throws(
      () => reexportSkill({ root: dir, specifier: 'skill:demo', from: '@fixture/upstream' }),
      /dependencies or peerDependencies/,
    );
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('encodes URL delimiters in local skill directory names', async () => {
  const dir = fixture();
  try {
    const original = path.join(dir, 'skills', 'demo');
    const special = path.join(dir, 'skills', 'demo#v1');
    fs.renameSync(original, special);
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo#v1' });
    const resolved = await resolveSkill({ library: dir, specifier: 'skill:demo' });
    assert.equal(resolved.sourceDir, fs.realpathSync(special) + path.sep);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});


test('preserves main and implicit index root exports when adding ./skillshop', () => {
  for (const mode of ['main', 'index']) {
    const dir = fixture();
    try {
      const pkgPath = path.join(dir, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath));
      delete pkg.exports;
      if (mode === 'main') {
        pkg.main = './src/main.js';
        fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'src', 'main.js'), 'export default {};\n');
      } else {
        fs.writeFileSync(path.join(dir, 'index.js'), 'module.exports = {};\n');
      }
      fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

      exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
      const built = JSON.parse(fs.readFileSync(pkgPath));
      assert.equal(built.exports['.'], mode === 'main' ? './src/main.js' : './index.js');
      assert.equal(built.exports['./skillshop'], './skillshop.manifest.mjs');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('failed rebuilds restore the source, generated manifest, and package metadata', () => {
  const dir = fixture();
  try {
    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const libraryPath = path.join(dir, 'skillshop.library.json');
    const manifestPath = path.join(dir, 'skillshop.manifest.mjs');
    const pkgPath = path.join(dir, 'package.json');
    const beforeLibrary = fs.readFileSync(libraryPath, 'utf8');
    const beforeManifest = fs.readFileSync(manifestPath, 'utf8');

    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    pkg.exports = { import: './index.js', './bad': './bad.js' };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    const brokenPackage = fs.readFileSync(pkgPath, 'utf8');

    assert.throws(
      () => unexportSkill({ root: dir, specifier: 'skill:demo' }),
      /mixes subpaths and conditions/,
    );
    assert.equal(fs.readFileSync(libraryPath, 'utf8'), beforeLibrary);
    assert.equal(fs.readFileSync(manifestPath, 'utf8'), beforeManifest);
    assert.equal(fs.readFileSync(pkgPath, 'utf8'), brokenPackage);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('does not claim user-authored package files as Skillshop-managed', () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    pkg.files.push('skills/demo');
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    let built = JSON.parse(fs.readFileSync(pkgPath));
    assert.ok(built.files.includes('skills/demo'));
    assert.ok(!built.skillshop.managedFiles.includes('skills/demo'));

    unexportSkill({ root: dir, specifier: 'skill:demo' });
    built = JSON.parse(fs.readFileSync(pkgPath));
    assert.ok(built.files.includes('skills/demo'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('rejects optional peer dependencies for re-exports', () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    pkg.peerDependencies = { '@fixture/upstream': '1.0.0' };
    pkg.peerDependenciesMeta = { '@fixture/upstream': { optional: true } };
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    assert.throws(
      () => reexportSkill({ root: dir, specifier: 'skill:demo', from: '@fixture/upstream' }),
      /dependencies or peerDependencies/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects in-package symlink skill sources that npm would omit', () => {
  const dir = fixture();
  try {
    const target = path.join(dir, 'skills', 'demo');
    const link = path.join(dir, 'skills', 'linked-demo');
    fs.symlinkSync(target, link, 'dir');

    assert.throws(
      () => exportSkill({ root: dir, specifier: 'skill:linked', source: './skills/linked-demo' }),
      /must not use symlinks/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('normalizes bare legacy main values into valid root export targets', () => {
  const dir = fixture();
  try {
    const pkgPath = path.join(dir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    delete pkg.exports;
    pkg.main = 'dist/index.js';
    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'index.js'), 'module.exports = {};\n');
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

    exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
    const built = JSON.parse(fs.readFileSync(pkgPath));
    assert.equal(built.exports['.'], './dist/index.js');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects symlinks anywhere inside an exported skill directory', () => {
  const dir = fixture();
  try {
    const manifestPath = path.join(dir, 'skills', 'demo', 'SKILL.md');
    const realManifest = path.join(dir, 'skills', 'demo', 'REAL-SKILL.md');
    fs.renameSync(manifestPath, realManifest);
    fs.symlinkSync(realManifest, manifestPath);

    assert.throws(
      () => exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' }),
      /must not contain symlinks/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects local skill source paths with npm glob metacharacters', () => {
  const dir = fixture();
  try {
    const original = path.join(dir, 'skills', 'demo');
    const special = path.join(dir, 'skills', 'demo[1]');
    fs.renameSync(original, special);

    assert.throws(
      () => exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo[1]' }),
      /npm glob metacharacters/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('resolves legacy main extension and directory fallbacks before exporting the root', () => {
  for (const mode of ['extension', 'directory', 'implicit-json']) {
    const dir = fixture();
    try {
      const pkgPath = path.join(dir, 'package.json');
      const pkg = JSON.parse(fs.readFileSync(pkgPath));
      delete pkg.exports;
      delete pkg.main;

      if (mode === 'extension' || mode === 'directory') {
        fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'dist', 'index.js'), 'module.exports = {};\n');
        pkg.main = mode === 'extension' ? 'dist/index' : 'dist';
      } else {
        fs.writeFileSync(path.join(dir, 'index.json'), '{}\n');
      }
      fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

      exportSkill({ root: dir, specifier: 'skill:demo', source: './skills/demo' });
      const built = JSON.parse(fs.readFileSync(pkgPath));
      assert.equal(
        built.exports['.'],
        mode === 'implicit-json' ? './index.json' : './dist/index.js',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});


test('rejects local skill sources under npm-excluded directories', () => {
  const dir = fixture();
  try {
    const source = path.join(dir, 'node_modules', 'local-skill');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(
      path.join(source, 'SKILL.md'),
      '---\nname: local-skill\ndescription: Local\nmetadata:\n  author: Test\n  version: "1"\n---\n',
    );

    assert.throws(
      () => exportSkill({ root: dir, specifier: 'skill:local', source: './node_modules/local-skill' }),
      /npm-excluded directory/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('canonicalizes a symlinked package root before preserving its legacy entry', () => {
  const real = fixture();
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-root-link-'));
  const linked = path.join(parent, 'library');
  try {
    const pkgPath = path.join(real, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath));
    delete pkg.exports;
    fs.writeFileSync(path.join(real, 'index.js'), 'module.exports = {};\n');
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
    fs.symlinkSync(real, linked, 'dir');

    exportSkill({ root: linked, specifier: 'skill:demo', source: './skills/demo' });
    const built = JSON.parse(fs.readFileSync(pkgPath));
    assert.equal(built.exports['.'], './index.js');
  } finally {
    fs.rmSync(real, { recursive: true, force: true });
    fs.rmSync(parent, { recursive: true, force: true });
  }
});
