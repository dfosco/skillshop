import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportSkill } from '../src/export.js';
import { buildSkillLibrary, validateSkillLibrary } from '../src/library.js';
import { installDeclaredUserSkills } from '../src/user-install.js';

const skillshopRoot = fileURLToPath(new URL('..', import.meta.url));

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-user-install-'));
  const packageRoot = path.join(root, 'package');
  const userSkillsDir = path.join(root, 'home', '.agents', 'skills');
  const skillDir = path.join(packageRoot, 'skills', 'demo');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(packageRoot, 'package.json'), JSON.stringify({
    name: 'skillshop-user-install-fixture',
    version: '1.0.0',
    type: 'module',
    files: [],
    skillshop: { userInstall: ['skill:demo'] },
    scripts: { postinstall: 'skillshop install-user . --if-global' },
  }, null, 2));
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Demo v1\n');
  exportSkill({ root: packageRoot, specifier: 'skill:demo', source: './skills/demo' });
  return { root, packageRoot, userSkillsDir, skillDir, target: path.join(userSkillsDir, 'demo') };
}

function pack(packageRoot, destination) {
  const output = execFileSync('npm', ['pack', packageRoot, '--pack-destination', destination, '--json', '--ignore-scripts'], {
    encoding: 'utf8',
  });
  return path.join(destination, JSON.parse(output)[0].filename);
}

test('declared user installation replaces an existing skill, including local edits and extra files', async () => {
  const { root, packageRoot, userSkillsDir, skillDir, target } = fixture();
  try {
    await installDeclaredUserSkills({ library: packageRoot, userSkillsDir });
    fs.writeFileSync(path.join(target, 'SKILL.md'), '# Locally edited\n');
    fs.writeFileSync(path.join(target, 'notes.md'), 'local addition\n');

    const first = await installDeclaredUserSkills({ library: packageRoot, userSkillsDir });
    assert.equal(first[0].updated, true);
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v1\n');
    assert.equal(fs.existsSync(path.join(target, 'notes.md')), false);

    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Demo v2\n');
    const update = await installDeclaredUserSkills({ library: packageRoot, userSkillsDir });
    assert.equal(update[0].updated, true);
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v2\n');
    assert.equal(fs.existsSync(path.join(target, '.skillshop-install.json')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('userInstall declarations must name unique exported skills', () => {
  const { root, packageRoot } = fixture();
  try {
    const packageFile = path.join(packageRoot, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    for (const declaration of [['skill:demo', 'skill:demo'], ['skill:private'], ['not-a-skill']]) {
      pkg.skillshop.userInstall = declaration;
      fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 2));
      assert.throws(() => validateSkillLibrary(packageRoot), /unique exported skill specifiers/);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('global npm installation installs and updates declared user skills; local installation skips them', () => {
  const { root, packageRoot, skillDir, target } = fixture();
  try {
    const skillshopTarball = pack(skillshopRoot, root);
    const packageFile = path.join(packageRoot, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
    pkg.dependencies = { skillshop: `file:${skillshopTarball}` };
    fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 2));
    buildSkillLibrary(packageRoot);

    const env = { ...process.env, HOME: path.join(root, 'home'), npm_config_cache: path.join(root, 'npm-cache') };
    const prefix = path.join(root, 'prefix');
    const firstTarball = pack(packageRoot, root);
    execFileSync('npm', ['install', '--prefix', path.join(root, 'local'), '--offline', '--no-audit', '--no-fund', firstTarball], { env });
    assert.equal(fs.existsSync(target), false);

    execFileSync('npm', ['install', '--global', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', firstTarball], { env });
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v1\n');

    fs.writeFileSync(path.join(target, 'SKILL.md'), '# Local edit\n');
    fs.writeFileSync(path.join(target, 'notes.md'), 'local addition\n');
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Demo v2\n');
    pkg.version = '1.0.1';
    fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 2));
    buildSkillLibrary(packageRoot);
    const updateTarball = pack(packageRoot, root);
    execFileSync('npm', ['install', '--global', '--prefix', prefix, '--offline', '--no-audit', '--no-fund', updateTarball], { env });
    assert.equal(fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8'), '# Demo v2\n');
    assert.equal(fs.existsSync(path.join(target, 'notes.md')), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
