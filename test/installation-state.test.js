import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportSkill } from '../src/export.js';
import { importSkill } from '../src/import.js';
import { installDeclaredUserSkills, uninstallUserSkill } from '../src/user-install.js';
import { readInstallationManifest } from '../src/installation-state.js';
import { readProjectState, readGlobalState, seedLegacyProject } from './helpers/installation-state.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-ownership-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const project = path.join(root, 'project');
  fs.mkdirSync(home); fs.mkdirSync(project);
  execFileSync('git', ['init', '-q'], { cwd: project });
  return { root, project, home, env: { ...process.env, HOME: home, SKILLSHOP_HOME: path.join(home, '.skillshop') } };
}
function run(f, args) { return spawnSync(process.execPath, [cli, ...args], { cwd: f.project, env: f.env, encoding: 'utf8' }); }
function ok(f, args) { const result = run(f, args); assert.equal(result.status, 0, result.stderr); return result; }
function packageFixture(f, name) {
  const directory = path.join(f.root, name);
  fs.mkdirSync(path.join(directory, 'skills', 'demo'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, type: 'module', skillshop: { userInstall: ['skill:demo'] } }));
  fs.writeFileSync(path.join(directory, 'skills', 'demo', 'SKILL.md'), `# ${name}\n`);
  exportSkill({ root: directory, specifier: 'skill:demo', source: './skills/demo' });
  return directory;
}

test('project ownership migrates from legacy root records without copying content or adopting other skills', (t) => {
  const f = fixture(t);
  ok(f, ['changelog']);
  const installed = path.join(f.project, '.agents', 'skills');
  const file = path.join(installed, 'changelog', 'SKILL.md');
  const stat = fs.statSync(file);
  const content = fs.readFileSync(file);
  seedLegacyProject(f.project, readProjectState(f.project), '.skillz-lock');
  fs.mkdirSync(path.join(installed, 'external'));
  fs.writeFileSync(path.join(installed, 'external', 'SKILL.md'), 'external');
  ok(f, ['list']);
  assert.equal(fs.existsSync(path.join(f.project, '.skillz-lock')), false);
  assert.equal(fs.existsSync(path.join(f.project, '.skillshop-lock')), false);
  const manifest = readInstallationManifest(installed);
  assert.deepEqual(Object.keys(manifest.skills), ['changelog', 'skillshop']);
  assert.equal(manifest.skills.changelog.owner.kind, 'skillshop');
  assert.equal(manifest.skills.changelog.paths, undefined);
  assert.equal(fs.statSync(file).ino, stat.ino);
  assert.deepEqual(fs.readFileSync(file), content);
  assert.equal(fs.readFileSync(path.join(installed, 'external', 'SKILL.md'), 'utf8'), 'external');
});

test('global legacy ownership migrates and global uninstall refuses unowned skills', (t) => {
  const f = fixture(t);
  ok(f, ['changelog', '--global']);
  const legacy = path.join(f.env.SKILLSHOP_HOME, 'global-skills.json');
  fs.writeFileSync(legacy, JSON.stringify(readGlobalState(f.home)));
  const directory = path.join(f.home, '.agents', 'skills');
  fs.rmSync(path.join(directory, '.skillshop-lock'));
  ok(f, ['list']);
  assert.equal(fs.existsSync(legacy), false);
  assert.equal(readInstallationManifest(directory).skills.changelog.owner.id, 'global');
  fs.mkdirSync(path.join(directory, 'external'));
  fs.writeFileSync(path.join(directory, 'external', 'SKILL.md'), 'external');
  const denied = run(f, ['uninstall', 'external', '--global']);
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /not a Skillshop-managed/);
  assert.equal(fs.readFileSync(path.join(directory, 'external', 'SKILL.md'), 'utf8'), 'external');
});

test('failed legacy migration preserves foreign ownership, skill bytes and legacy evidence', async (t) => {
  const f = fixture(t);
  const pkg = packageFixture(f, 'app-a');
  const directory = path.join(f.project, '.agents', 'skills');
  await importSkill({ library: pkg, specifier: 'skill:demo', cwd: f.project });
  const file = path.join(directory, 'demo', 'SKILL.md');
  const legacy = path.join(f.project, '.skillshop-lock');
  fs.writeFileSync(legacy, JSON.stringify({ lockfileVersion: 2, registry: 'local', skills: { demo: { paths: ['.agents/skills/demo'] } } }));
  const before = [legacy, file, path.join(directory, '.skillshop-lock')].map((p) => fs.readFileSync(p));
  const denied = run(f, ['list']);
  assert.equal(denied.status, 1);
  assert.match(denied.stderr, /owned by package-import:app-a/);
  assert.deepEqual([legacy, file, path.join(directory, '.skillshop-lock')].map((p) => fs.readFileSync(p)), before);
});

test('package installers reject unmanaged and foreign skills, update own copies and prune removed declarations', async (t) => {
  const f = fixture(t);
  const appA = packageFixture(f, 'app-a');
  const appB = packageFixture(f, 'app-b');
  const directory = path.join(f.home, '.agents', 'skills');
  fs.mkdirSync(path.join(directory, 'demo'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'demo', 'SKILL.md'), 'unmanaged');
  await assert.rejects(installDeclaredUserSkills({ library: appA, userSkillsDir: directory }), /not a Skillshop-managed/);
  fs.rmSync(path.join(directory, 'demo'), { recursive: true });
  await installDeclaredUserSkills({ library: appA, userSkillsDir: directory });
  await assert.rejects(installDeclaredUserSkills({ library: appB, userSkillsDir: directory }), /owned by package:app-a/);
  assert.throws(() => uninstallUserSkill({ library: appB, specifier: 'skill:demo', userSkillsDir: directory }), /owned by package:app-a/);
  fs.writeFileSync(path.join(appA, 'skills', 'demo', 'SKILL.md'), 'app-a update');
  await installDeclaredUserSkills({ library: appA, userSkillsDir: directory });
  assert.equal(fs.readFileSync(path.join(directory, 'demo', 'SKILL.md'), 'utf8'), 'app-a update');
  const pkg = JSON.parse(fs.readFileSync(path.join(appA, 'package.json')));
  pkg.skillshop.userInstall = [];
  fs.writeFileSync(path.join(appA, 'package.json'), JSON.stringify(pkg));
  await installDeclaredUserSkills({ library: appA, userSkillsDir: directory });
  assert.equal(fs.existsSync(path.join(directory, 'demo')), false);
  assert.deepEqual(readInstallationManifest(directory).skills, {});
});

test('unrelated agent directory symlinks without ownership records do not block CLI installs', (t) => {
  const f = fixture(t);
  const external = path.join(f.root, 'external-agent');
  fs.mkdirSync(external);
  fs.symlinkSync(external, path.join(f.home, '.claude'), 'dir');
  fs.symlinkSync(external, path.join(f.project, '.claude'), 'dir');
  ok(f, ['changelog']);
  ok(f, ['changelog', '--global']);
  assert.equal(fs.lstatSync(path.join(f.home, '.claude')).isSymbolicLink(), true);
  assert.deepEqual(fs.readdirSync(external), []);
});
