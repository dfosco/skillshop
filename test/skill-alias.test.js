import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readInstallationManifest } from '../src/installation-state.js';
import { exportSkill } from '../src/export.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-alias-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  const state = path.join(home, '.skillshop');
  const project = path.join(root, 'project');
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(project);
  execFileSync('git', ['init', '-q'], { cwd: project });
  const env = { ...process.env, HOME: home, SKILLSHOP_HOME: state };
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: project, env, encoding: 'utf8' });
  const ok = (...args) => {
    const result = run(...args);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    return result.stdout;
  };
  const fail = (pattern, ...args) => {
    const result = run(...args);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, pattern);
  };
  return { root, home, state, project, env, ok, fail };
}

function installFixture(directory, name) {
  const manifest = path.join(directory, name, 'SKILL.md');
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  fs.writeFileSync(manifest, `---\nname: ${name}\ndescription: Test skill\n---\n\nOriginal instructions.\n`);
  return manifest;
}

test('a project alias routes to the live skill, survives ordinary installs, and stays local', (t) => {
  const { project, home, env, ok, fail } = fixture(t);
  const directory = path.join(project, '.agents', 'skills');
  const target = installFixture(directory, 'review');
  const alias = path.join(directory, 'pr', 'SKILL.md');
  const original = fs.readFileSync(target, 'utf8');
  assert.match(ok('alias', 'pr', 'review'), /Installed alias pr for review/);
  const contents = fs.readFileSync(alias, 'utf8');
  assert.match(contents, /name: "pr"/);
  assert.match(contents, /Read `\.\.\/review\/SKILL.md`.*original request.*arguments/);
  assert.doesNotMatch(contents, /Original instructions/);
  assert.deepEqual(readInstallationManifest(directory).skills.pr.source, { kind: 'alias', target: 'review' });
  assert.match(ok('alias', 'pr', 'review'), /already installed/);
  fail(/itself an alias/, 'alias', 'chain', 'pr');

  assert.equal(fs.existsSync(path.join(home, 'skillshop-library')), false);
  execFileSync('git', ['check-ignore', '--quiet', '.agents/skills/pr/SKILL.md'], { cwd: project });
  ok('install', 'skillshop');
  ok('update');
  assert.equal(fs.readFileSync(alias, 'utf8'), contents);
  assert.equal(fs.readFileSync(target, 'utf8'), original);

  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"alias-pack-fixture","version":"1.0.0","files":[".agents"]}\n');
  assert.throws(() => exportSkill({ root: project, specifier: 'skill:pr', source: '.agents/skills/pr' }), /local alias.*cannot be exported/);
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: project, env, encoding: 'utf8' }));
  assert.ok(pack.files.some((entry) => entry.path === '.agents/skills/review/SKILL.md'));
  assert.ok(pack.files.every((entry) => !entry.path.startsWith('.agents/skills/pr/')));

  fs.writeFileSync(path.join(project, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":".agents/skills"}\n');
  ok('library', 'init', project);
  assert.doesNotMatch(ok('library', 'list'), /^pr:/m);
  ok('sync');
  ok('uninstall', 'pr');
  assert.equal(fs.existsSync(alias), false);
  assert.equal(readInstallationManifest(directory).skills.pr, undefined);
  assert.equal(fs.readFileSync(target, 'utf8'), original);
});

test('aliases follow the target scope and require a selection when both targets exist', (t) => {
  const { project, home, state, ok, fail } = fixture(t);
  const localDirectory = path.join(project, '.claude', 'skills');
  const userDirectory = path.join(home, '.claude', 'skills');
  fs.writeFileSync(path.join(state, 'config.json'), '{"configVersion":1,"agents":["claude","copilot"]}\n');
  installFixture(localDirectory, 'local-review');
  const target = installFixture(userDirectory, 'review');
  fail(/not installed/, 'alias', 'shortcut', 'local-review', '--global');
  fail(/not installed/, 'alias', 'shortcut', 'review', '--local');
  ok('alias', 'auto-review', 'review');
  assert.ok(fs.existsSync(path.join(userDirectory, 'auto-review', 'SKILL.md')));
  assert.equal(fs.existsSync(path.join(localDirectory, 'auto-review')), false);

  installFixture(localDirectory, 'review');
  fail(/installed locally and globally.*--local or --global/, 'alias', 'shortcut', 'review');
  fail(/Usage: skillshop alias/, 'alias', 'shortcut', 'review', '--local', '--global');
  assert.equal(fs.existsSync(path.join(userDirectory, 'shortcut')), false);
  assert.equal(fs.existsSync(path.join(localDirectory, 'shortcut')), false);
  ok('alias', 'project-review', 'review', '--local');
  ok('--global', 'alias', 'user-review', 'review');
  assert.ok(fs.existsSync(path.join(localDirectory, 'project-review', 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(userDirectory, 'user-review', 'SKILL.md')));
  assert.equal(fs.existsSync(path.join(project, '.github', 'skills', 'project-review')), false);
  assert.equal(fs.existsSync(path.join(home, '.copilot', 'skills', 'user-review')), false);
  ok('uninstall', 'user-review', '--global');
  assert.ok(fs.existsSync(target));
  assert.equal(fs.existsSync(path.join(userDirectory, 'user-review')), false);
});

test('alias validation refuses unsafe names and preflights every destination before writing', (t) => {
  const { project, state, fail } = fixture(t);
  fs.writeFileSync(path.join(state, 'config.json'), '{"configVersion":1,"agents":["codex","claude"]}\n');
  const codex = path.join(project, '.agents', 'skills');
  const claude = path.join(project, '.claude', 'skills');
  installFixture(codex, 'review');
  installFixture(claude, 'review');
  const existing = installFixture(claude, 'shortcut');
  fail(/different name/, 'alias', 'review', 'review');
  fail(/invalid skill name/, 'alias', '../shortcut', 'review');
  fail(/not installed/, 'alias', 'shortcut', 'missing');
  fail(/exists and is not managed/, 'alias', 'shortcut', 'review');
  assert.equal(fs.existsSync(path.join(codex, 'shortcut')), false);
  assert.match(fs.readFileSync(existing, 'utf8'), /Original instructions/);
});
