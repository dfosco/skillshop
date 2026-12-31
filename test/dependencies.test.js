import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseDependencyReference, skillIntegrity } from '../src/dependencies.js';

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const remote = 'https://github.com/alice/skillshop-library.git';
function git(cwd, ...args) { return execFileSync(realGit, args, { cwd, encoding: 'utf8' }).trim(); }
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-dependency-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = path.join(root, 'project');
  const upstream = path.join(root, 'upstream');
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  for (const directory of [project, upstream, home, bin]) fs.mkdirSync(directory);
  git(project, 'init', '-q');
  git(upstream, 'init', '-q', '-b', 'main');
  git(upstream, 'config', 'user.email', 'test@example.invalid');
  git(upstream, 'config', 'user.name', 'Skillshop dependency tests');
  fs.writeFileSync(path.join(upstream, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"."}\n');
  const source = path.join(upstream, 'review');
  fs.mkdirSync(path.join(source, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(source, 'SKILL.md'), '---\nname: review\ndescription: Review fixture\n---\nOriginal release\n');
  fs.writeFileSync(path.join(source, '.hidden'), Buffer.from([0, 255, 13, 10]));
  fs.writeFileSync(path.join(source, 'scripts', 'run.sh'), `#!/bin/sh\ntouch '${path.join(root, 'executed')}'\n`, { mode: 0o755 });
  fs.chmodSync(path.join(source, 'scripts', 'run.sh'), 0o755);
  git(upstream, 'add', '.'); git(upstream, 'commit', '-qm', 'Original skill');
  const commit = git(upstream, 'rev-parse', 'HEAD');
  git(upstream, 'tag', '-a', 'v1.0.0', '-m', 'Original release');
  const log = path.join(root, 'git-requests.log');
  const shim = path.join(bin, 'git');
  fs.writeFileSync(shim, `#!/usr/bin/env node
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2).map(x => x === ${JSON.stringify(remote)} ? process.env.SKILLSHOP_TEST_REMOTE : x);
fs.appendFileSync(process.env.SKILLSHOP_TEST_GIT_LOG, JSON.stringify(args) + '\\n');
const r = spawnSync(${JSON.stringify(realGit)}, args);
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
process.exitCode = r.status ?? 1;
`);
  fs.chmodSync(shim, 0o755);
  const env = { ...process.env, HOME: home, SKILLSHOP_HOME: path.join(home, '.skillshop'), PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    SKILLSHOP_TEST_REMOTE: upstream, SKILLSHOP_TEST_GIT_LOG: log };
  const installed = path.join(project, '.agents', 'skills', 'review');
  return { root, project, upstream, source, home, env, commit, log, installed };
}
function run(f, args, { cwd = f.project, env = {} } = {}) {
  return spawnSync(process.execPath, [cli, ...args], { cwd, env: { ...f.env, ...env }, encoding: 'utf8' });
}
function ok(f, args, options) { const r = run(f, args, options); assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`); return r; }
function json(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function advance(f) {
  fs.appendFileSync(path.join(f.source, 'SKILL.md'), 'New upstream content\n');
  git(f.upstream, 'add', '.'); git(f.upstream, 'commit', '-qm', 'Updated skill');
  git(f.upstream, 'tag', 'v2.0.0');
  return git(f.upstream, 'rev-parse', 'HEAD');
}

test('dependency references accept explicit tags/commits and reject unsafe refs', () => {
  assert.equal(parseDependencyReference('@alice/review@v1.0.0').ref, 'v1.0.0');
  assert.equal(parseDependencyReference('@alice/review').ref, null);
  for (const value of ['alice/review', '@alice/review@', '@alice/review@--upload-pack=x', '@alice/review@../outside', '@alice/review@v1:other']) {
    assert.throws(() => parseDependencyReference(value));
  }
});

test('declared dependencies lock immutable commits and complete-tree integrity without personal state', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const manifest = json(path.join(f.project, 'skillshop.json'));
  const lock = json(path.join(f.project, 'skillshop-lock.json'));
  assert.deepEqual(manifest.dependencies, { review: '@alice/review@v1.0.0' });
  assert.equal(lock.dependencies.review.commit, f.commit);
  assert.equal(lock.dependencies.review.integrity, skillIntegrity(f.installed));
  assert.deepEqual(fs.readFileSync(path.join(f.installed, '.hidden')), Buffer.from([0, 255, 13, 10]));
  assert.equal(fs.statSync(path.join(f.installed, 'scripts', 'run.sh')).mode & 0o111, 0o111);
  const installation = json(path.join(path.dirname(f.installed), '.skillshop-lock'));
  assert.equal(installation.skills.review.owner.kind, 'dependency');
  assert.equal(installation.skills.review.source.commit, f.commit);
  assert.equal(fs.existsSync(path.join(f.project, '.skillshop-lock')), false);
  assert.equal(fs.existsSync(path.join(f.home, 'skillshop-library')), false);
  assert.equal(fs.existsSync(path.join(f.env.SKILLSHOP_HOME, 'library-selection.json')), false);
  assert.equal(fs.existsSync(path.join(f.root, 'executed')), false);
  for (const name of ['.agents/skills/.skillshop-lock', '.agents/skills/review/SKILL.md']) {
    assert.equal(spawnSync(realGit, ['check-ignore', '-q', name], { cwd: f.project }).status, 0);
  }
  assert.equal(spawnSync(realGit, ['check-ignore', '-q', '.agents/skills/unmanaged/SKILL.md'], { cwd: f.project }).status, 1);
  for (const name of ['skillshop.json', 'skillshop-lock.json']) {
    assert.equal(spawnSync(realGit, ['check-ignore', '-q', name], { cwd: f.project }).status, 1);
  }
});

test('restore uses the locked commit after a tag moves and works in another checkout', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const original = fs.readFileSync(path.join(f.installed, 'SKILL.md'));
  const lockBytes = fs.readFileSync(path.join(f.project, 'skillshop-lock.json'));
  advance(f); git(f.upstream, 'tag', '-f', 'v1.0.0');
  fs.rmSync(f.installed, { recursive: true });
  ok(f, ['ci']);
  assert.deepEqual(fs.readFileSync(path.join(f.installed, 'SKILL.md')), original);
  assert.deepEqual(fs.readFileSync(path.join(f.project, 'skillshop-lock.json')), lockBytes);
  const other = path.join(f.root, 'another-project'); fs.mkdirSync(other); git(other, 'init', '-q');
  for (const name of ['skillshop.json', 'skillshop-lock.json']) fs.copyFileSync(path.join(f.project, name), path.join(other, name));
  ok(f, ['install', '--frozen-lockfile'], { cwd: other });
  assert.deepEqual(fs.readFileSync(path.join(other, '.agents', 'skills', 'review', 'SKILL.md')), original);
  assert.deepEqual(fs.readFileSync(path.join(other, 'skillshop-lock.json')), lockBytes);
});

test('current dependency installs are idempotent and avoid upstream requests', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review']);
  const files = [path.join(f.installed, 'SKILL.md'), path.join(f.project, 'skillshop-lock.json'), path.join(path.dirname(f.installed), '.skillshop-lock')];
  const before = files.map((file) => ({ ino: fs.statSync(file).ino, mtime: fs.statSync(file).mtimeMs }));
  const upstreamRequests = () => fs.readFileSync(f.log, 'utf8').split('\n').filter((line) => line && JSON.parse(line).includes(f.upstream));
  const requests = upstreamRequests();
  advance(f);
  ok(f, ['install']);
  assert.deepEqual(files.map((file) => ({ ino: fs.statSync(file).ino, mtime: fs.statSync(file).mtimeMs })), before);
  assert.deepEqual(upstreamRequests(), requests);
});

test('frozen installs reject missing or stale locks before touching output or fetching', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const manifestFile = path.join(f.project, 'skillshop.json');
  const manifest = json(manifestFile); manifest.dependencies.review = '@alice/review@v2.0.0';
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  const before = fs.readFileSync(path.join(f.installed, 'SKILL.md'));
  const requests = fs.readFileSync(f.log, 'utf8');
  const stale = run(f, ['ci']);
  assert.equal(stale.status, 1); assert.match(stale.stderr, /frozen install refused/);
  assert.deepEqual(fs.readFileSync(path.join(f.installed, 'SKILL.md')), before);
  assert.equal(fs.readFileSync(f.log, 'utf8'), requests);
  fs.rmSync(path.join(f.project, 'skillshop-lock.json'));
  assert.equal(run(f, ['ci']).status, 1);
});

test('integrity mismatches leave installed content and ownership unchanged', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const lockFile = path.join(f.project, 'skillshop-lock.json');
  const lock = json(lockFile); lock.dependencies.review.integrity = `sha256-${'A'.repeat(43)}=`;
  fs.writeFileSync(lockFile, JSON.stringify(lock));
  const files = [lockFile, path.join(f.project, 'skillshop.json'), path.join(path.dirname(f.installed), '.skillshop-lock'), path.join(f.installed, 'SKILL.md')];
  const before = files.map((file) => fs.readFileSync(file));
  const r = run(f, ['ci']); assert.equal(r.status, 1); assert.match(r.stderr, /integrity mismatch/);
  assert.deepEqual(files.map((file) => fs.readFileSync(file)), before);
});

test('dependency installs refuse unmanaged collisions before creating project files or fetching', (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.installed, { recursive: true });
  fs.writeFileSync(path.join(f.installed, 'SKILL.md'), 'unmanaged');
  const r = run(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  assert.equal(r.status, 1); assert.match(r.stderr, /not a Skillshop-managed/);
  assert.equal(fs.readFileSync(path.join(f.installed, 'SKILL.md'), 'utf8'), 'unmanaged');
  assert.equal(fs.existsSync(path.join(f.project, 'skillshop.json')), false);
  assert.equal(fs.existsSync(path.join(f.project, 'skillshop-lock.json')), false);
  assert.equal(fs.existsSync(f.log), false);
});

test('failed dependency lock writes roll back content, ownership and declarations', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']); advance(f);
  const files = [path.join(f.project, 'skillshop-lock.json'), path.join(f.project, 'skillshop.json'), path.join(path.dirname(f.installed), '.skillshop-lock'), path.join(f.installed, 'SKILL.md')];
  const before = files.map((file) => fs.readFileSync(file));
  const preload = path.join(f.root, 'fail-lock.cjs');
  fs.writeFileSync(preload, `const fs = require('node:fs'); const rename = fs.renameSync; fs.renameSync = function(from, to) { if (to === ${JSON.stringify(path.join(fs.realpathSync(f.project), 'skillshop-lock.json'))}) throw new Error('injected dependency lock write failure'); return rename.call(this, from, to); };`);
  const r = run(f, ['dependency', 'add', '@alice/review@v2.0.0'], { env: { NODE_OPTIONS: `--require ${preload}` } });
  assert.equal(r.status, 1); assert.match(r.stderr, /injected dependency lock write failure/);
  assert.deepEqual(files.map((file) => fs.readFileSync(file)), before);
  assert.deepEqual(fs.readdirSync(path.dirname(f.installed)).sort(), ['.skillshop-lock', 'review']);
});

test('dependency removal preserves other owners and refuses foreign replacement ownership', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const installedManifest = path.join(path.dirname(f.installed), '.skillshop-lock');
  const manifest = json(installedManifest);
  fs.mkdirSync(path.join(path.dirname(f.installed), 'external'));
  fs.writeFileSync(path.join(path.dirname(f.installed), 'external', 'SKILL.md'), 'external');
  manifest.skills.external = { owner: { kind: 'package', id: 'external-app' } };
  fs.writeFileSync(installedManifest, JSON.stringify(manifest));
  ok(f, ['dependency', 'remove', 'review']);
  assert.deepEqual(json(path.join(f.project, 'skillshop.json')).dependencies, {});
  assert.deepEqual(json(path.join(f.project, 'skillshop-lock.json')).dependencies, {});
  assert.equal(fs.existsSync(f.installed), false);
  assert.equal(fs.readFileSync(path.join(path.dirname(f.installed), 'external', 'SKILL.md'), 'utf8'), 'external');
  assert.equal(json(installedManifest).skills.external.owner.id, 'external-app');
  ok(f, ['dependency', 'add', '@alice/review@v1.0.0']);
  const changed = json(installedManifest); changed.skills.review.owner = { kind: 'package', id: 'other-app' };
  fs.writeFileSync(installedManifest, JSON.stringify(changed));
  const declared = fs.readFileSync(path.join(f.project, 'skillshop.json'));
  const denied = run(f, ['dependency', 'remove', 'review']);
  assert.equal(denied.status, 1); assert.match(denied.stderr, /owned by package:other-app/);
  assert.deepEqual(fs.readFileSync(path.join(f.project, 'skillshop.json')), declared);
});


test('explicit dependency update resolves new upstream revisions while ordinary installs stay locked', (t) => {
  const f = fixture(t);
  ok(f, ['dependency', 'add', '@alice/review']);
  const newer = advance(f);
  ok(f, ['dependency', 'update', 'review']);
  assert.equal(json(path.join(f.project, 'skillshop-lock.json')).dependencies.review.commit, newer);
  assert.match(fs.readFileSync(path.join(f.installed, 'SKILL.md'), 'utf8'), /New upstream content/);
  assert.deepEqual(json(path.join(f.project, 'skillshop.json')).dependencies, { review: '@alice/review' });
});
