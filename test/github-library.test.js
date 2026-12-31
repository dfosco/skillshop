import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectManifest, globalManifest, readProjectState, readGlobalState, seedLegacyProject } from './helpers/installation-state.js';
import { parseGitHubSkillReference } from '../src/github-library.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');
const remoteUrl = 'https://github.com/alice/skillshop-library.git';
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-github-'));
  const home = path.join(root, 'home');
  const stateHome = path.join(home, '.skillshop');
  const project = path.join(root, 'project');
  const fakeBin = path.join(root, 'bin');
  const gitLog = path.join(root, 'git.log');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(fakeBin, { recursive: true });
  execFileSync(realGit, ['init', '-q'], { cwd: project });
  const shim = path.join(fakeBin, 'git');
  fs.writeFileSync(shim, `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const url = process.env.SKILLSHOP_TEST_GITHUB_URL;
const originalArgs = process.argv.slice(2);
if (originalArgs.includes(url) && process.env.SKILLSHOP_TEST_PRIVATE_REPO === '1') {
  const credentials = spawnSync(process.env.SKILLSHOP_REAL_GIT, ['credential', 'fill'], {
    input: 'url=' + url + '\\n\\n', encoding: 'utf8'
  });
  if (credentials.status !== 0 || !credentials.stdout.split('\\n').includes('password=fixture-token')) {
    process.stderr.write('fixture authentication failed\\n');
    process.exit(1);
  }
}
const args = originalArgs.map((value) => value === url ? process.env.SKILLSHOP_TEST_GITHUB_REPO : value);
fs.appendFileSync(process.env.SKILLSHOP_TEST_GIT_LOG, JSON.stringify(args) + '\\n');
const result = spawnSync(process.env.SKILLSHOP_REAL_GIT, args, { encoding: null });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exitCode = result.status ?? 1;
`);
  fs.chmodSync(shim, 0o755);
  return {
    root, home, stateHome, project, fakeBin, gitLog,
    env: {
      ...process.env,
      HOME: home,
      GIT_CONFIG_GLOBAL: path.join(home, '.gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      SKILLSHOP_HOME: stateHome,
      PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
      SKILLSHOP_REAL_GIT: realGit,
      SKILLSHOP_TEST_GITHUB_URL: remoteUrl,
      SKILLSHOP_TEST_GIT_LOG: gitLog
    }
  };
}

function createRemote(root, { config = { schemaVersion: 1, skillsDirectory: './skills' }, skillName = 'example', symlinkSkillFile = false } = {}) {
  const work = path.join(root, 'remote-work');
  const bare = path.join(root, 'remote.git');
  fs.mkdirSync(work, { recursive: true });
  execFileSync(realGit, ['init', '-q', '-b', 'release'], { cwd: work });
  execFileSync(realGit, ['config', 'user.email', 'skillshop-test@example.invalid'], { cwd: work });
  execFileSync(realGit, ['config', 'user.name', 'Skillshop Test'], { cwd: work });
  fs.writeFileSync(path.join(work, 'skillshop-library.json'), `${JSON.stringify(config, null, 2)}\n`);
  const skillPath = config.skillsDirectory === '.' ? path.join(work, skillName) : path.join(work, config.skillsDirectory, skillName);
  fs.mkdirSync(path.join(skillPath, 'references'), { recursive: true });
  fs.mkdirSync(path.join(skillPath, 'references', 'nested', 'archive'), { recursive: true });
  fs.mkdirSync(path.join(skillPath, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(skillPath, 'SKILL.md'), `---\nname: ${skillName}\ndescription: Remote ${skillName} skill.\n---\n\nRemote source.\n`);
  fs.writeFileSync(path.join(skillPath, '.hidden-reference'), 'hidden asset\n');
  fs.writeFileSync(path.join(skillPath, 'references', 'guide.md'), 'reference asset\n');
  fs.writeFileSync(path.join(skillPath, 'references', 'nested', 'archive', 'deep.md'), 'deep reference asset\n');
  fs.writeFileSync(path.join(skillPath, 'references', 'binary.dat'), Buffer.from([0, 255, 1, 0, 128, 10, 42]));
  const script = path.join(skillPath, 'scripts', 'run.sh');
  fs.writeFileSync(script, `#!/bin/sh\nprintf executed > '${path.join(root, 'executed-marker')}'\n`, { mode: 0o755 });
  fs.chmodSync(script, 0o755);
  if (symlinkSkillFile) fs.symlinkSync('../outside', path.join(skillPath, 'references', 'unsafe-link'));
  execFileSync(realGit, ['add', '-A'], { cwd: work });
  execFileSync(realGit, ['commit', '-qm', 'fixture skill'], { cwd: work });
  const commit = execFileSync(realGit, ['rev-parse', 'HEAD'], { cwd: work, encoding: 'utf8' }).trim();
  execFileSync(realGit, ['clone', '--bare', '-q', work, bare]);
  return { bare, commit, skillPath };
}

function run(f, args, repository = null) {
  const env = { ...f.env, SKILLSHOP_TEST_GITHUB_REPO: repository ?? path.join(f.root, 'missing.git') };
  return spawnSync(process.execPath, [cliPath, ...args], { cwd: f.project, encoding: 'utf8', env });
}

function runOk(f, args, repository) {
  const result = run(f, args, repository);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function digest(filePath) {
  return fs.readFileSync(filePath);
}

function treeSnapshot(root) {
  const entries = [];
  const visit = (directory, relative = '') => {
    for (const name of fs.readdirSync(directory).sort()) {
      const absolute = path.join(directory, name);
      const child = relative ? path.join(relative, name) : name;
      const stat = fs.lstatSync(absolute);
      assert.equal(stat.isSymbolicLink(), false, `unexpected symlink: ${absolute}`);
      if (stat.isDirectory()) visit(absolute, child);
      else {
        assert.equal(stat.isFile(), true, `unexpected non-regular entry: ${absolute}`);
        entries.push({ path: child.split(path.sep).join('/'), bytes: digest(absolute).toString('base64'), mode: stat.mode & 0o777 });
      }
    }
  };
  visit(root);
  return entries;
}

function writeSkill(parent, name, contents) {
  const directory = path.join(parent, name);
  fs.mkdirSync(directory, { recursive: true });
  const manifest = path.join(directory, 'SKILL.md');
  fs.writeFileSync(manifest, contents);
  return manifest;
}

test('download discovers a non-main default branch, preserves full skill assets and writes only library source', () => {
  const f = fixture();
  const remote = createRemote(f.root);
  try {
    const output = runOk(f, ['download', '@alice/example'], remote.bare);
    const library = path.join(f.home, 'skillshop-library');
    const source = path.join(library, 'skills', 'example');
    assert.match(output, new RegExp(remote.commit));
    assert.deepEqual(JSON.parse(digest(path.join(library, 'skillshop-library.json'))), { schemaVersion: 1, skillsDirectory: 'skills' });
    assert.equal(digest(path.join(source, 'SKILL.md')).toString(), digest(path.join(remote.skillPath, 'SKILL.md')).toString());
    assert.equal(digest(path.join(source, '.hidden-reference')).toString(), 'hidden asset\n');
    assert.equal(digest(path.join(source, 'references', 'guide.md')).toString(), 'reference asset\n');
    assert.deepEqual(treeSnapshot(source), treeSnapshot(remote.skillPath));
    assert.equal(fs.statSync(path.join(source, 'scripts', 'run.sh')).mode & 0o111, 0o111);
    assert.ok(!fs.existsSync(path.join(f.root, 'executed-marker')));
    assert.ok(!fs.existsSync(path.join(f.project, '.agents', 'skills', 'example')));
    assert.ok(!fs.existsSync(path.join(f.project, '.skillshop-lock')));
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'example', 'package.json')));
    const origin = JSON.parse(digest(path.join(library, 'skillshop-library-sources.json'))).skills.example;
    assert.deepEqual(origin, { repository: remoteUrl, commit: remote.commit });
    assert.equal(JSON.parse(digest(path.join(f.stateHome, 'library-selection.json'))).root, library);
    const gitCalls = fs.readFileSync(f.gitLog, 'utf8');
    assert.match(gitCalls, /"ls-remote","--symref"/);
    assert.match(gitCalls, /refs\/heads\/release/);
    assert.doesNotMatch(gitCalls, /"main"/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('qualified install downloads once, installs from the library and reuses same-origin local edits', () => {
  const f = fixture();
  const remote = createRemote(f.root);
  try {
    runOk(f, ['install', '@alice/example'], remote.bare);
    const sourceManifest = path.join(f.home, 'skillshop-library', 'skills', 'example', 'SKILL.md');
    const installedManifest = path.join(f.project, '.agents', 'skills', 'example', 'SKILL.md');
    const sourceTree = path.dirname(sourceManifest);
    const installedTree = path.dirname(installedManifest);
    assert.deepEqual(treeSnapshot(sourceTree), treeSnapshot(remote.skillPath));
    assert.deepEqual(treeSnapshot(installedTree), treeSnapshot(remote.skillPath));
    assert.equal(JSON.parse(digest(projectManifest(f.project))).skills.example.source.kind, 'personal-library');
    const lsRemoteBefore = fs.readFileSync(f.gitLog, 'utf8').split('\n').filter((line) => line.includes('ls-remote')).length;
    fs.appendFileSync(sourceManifest, '\nEdited in the personal library.\n');
    runOk(f, ['i', '@alice/example'], remote.bare);
    const lsRemoteAfter = fs.readFileSync(f.gitLog, 'utf8').split('\n').filter((line) => line.includes('ls-remote')).length;
    assert.equal(lsRemoteAfter, lsRemoteBefore);
    assert.deepEqual(treeSnapshot(installedTree), treeSnapshot(sourceTree));
    runOk(f, ['add', '@alice/example', '--global'], remote.bare);
    assert.deepEqual(treeSnapshot(path.join(f.home, '.agents', 'skills', 'example')), treeSnapshot(sourceTree));
    assert.ok(!fs.existsSync(path.join(f.root, 'executed-marker')));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('qualified install authenticates to a private library using the caller’s Git credential helper', (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const remote = createRemote(f.root);
  f.env.SKILLSHOP_TEST_PRIVATE_REPO = '1';
  f.env.GIT_DIR = path.join(f.project, '.git');
  fs.writeFileSync(path.join(f.home, '.git-credentials'), 'https://alice:fixture-token@github.com\n');
  execFileSync(realGit, ['config', '--local', 'credential.helper', 'store'], { cwd: f.project });

  const args = ['install', '@alice/example'];
  const library = path.join(f.home, 'skillshop-library');
  const installed = path.join(f.project, '.agents', 'skills', 'example');
  const rejected = run(f, args, remote.bare);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /fixture authentication failed/);
  assert.match(rejected.stderr, /verify that Git is configured with credentials/);
  assert.equal(fs.existsSync(library), false);
  assert.equal(fs.existsSync(installed), false);

  execFileSync(realGit, ['config', '--global', 'credential.https://github.com.helper', 'store'], { env: f.env });
  const output = runOk(f, args, remote.bare);
  assert.doesNotMatch(output, /fixture-token/);
  assert.deepEqual(treeSnapshot(installed), treeSnapshot(remote.skillPath));
  const origin = JSON.parse(digest(path.join(library, 'skillshop-library-sources.json'))).skills.example;
  assert.deepEqual(origin, { repository: remoteUrl, commit: remote.commit });
});

test('qualified install follows the caller’s GitHub SSH URL rewrite', (t) => {
  const f = fixture();
  t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const remote = createRemote(f.root);
  const ssh = path.join(f.fakeBin, 'ssh');
  fs.writeFileSync(ssh, `#!/bin/sh
[ "$1" = "git@github.com" ] && [ "$2" = "git-upload-pack '/alice/skillshop-library.git'" ] || exit 1
exec "$SKILLSHOP_REAL_GIT" upload-pack "$SKILLSHOP_TEST_GITHUB_REPO"
`, { mode: 0o755 });
  f.env.SKILLSHOP_TEST_GITHUB_URL = '';
  f.env.GIT_SSH = ssh;
  f.env.GIT_SSH_VARIANT = 'simple';
  delete f.env.GIT_SSH_COMMAND;
  execFileSync(realGit, ['config', '--global', 'url.ssh://git@github.com/.insteadOf', 'https://github.com/'], { env: f.env });

  runOk(f, ['install', '@alice/example'], remote.bare);
  assert.deepEqual(treeSnapshot(path.join(f.project, '.agents', 'skills', 'example')), treeSnapshot(remote.skillPath));
});

test('qualified global install targets the configured user skills path', () => {
  const f = fixture();
  const remote = createRemote(f.root);
  try {
    runOk(f, ['--global', 'install', '@alice/example'], remote.bare);
    const installed = path.join(f.home, '.agents', 'skills', 'example', 'SKILL.md');
    const source = path.join(f.home, 'skillshop-library', 'skills', 'example', 'SKILL.md');
    assert.deepEqual(treeSnapshot(path.dirname(source)), treeSnapshot(remote.skillPath));
    assert.deepEqual(treeSnapshot(path.dirname(installed)), treeSnapshot(remote.skillPath));
    assert.equal(readGlobalState(f.home).skills.example.copies[path.dirname(installed)].source.kind, 'personal-library');
    assert.ok(!fs.existsSync(path.join(f.project, '.skillshop-lock')));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('authored collisions require force, and force changes only the selected skill source', () => {
  const f = fixture();
  const remote = createRemote(f.root);
  const library = path.join(f.root, 'library');
  const source = path.join(library, 'skills', 'example');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  fs.writeFileSync(path.join(library, 'README.md'), 'Keep library notes.\n');
  fs.writeFileSync(path.join(source, 'SKILL.md'), '---\nname: example\ndescription: Authored local skill.\n---\n\nOld source.\n');
  fs.mkdirSync(f.stateHome, { recursive: true });
  fs.writeFileSync(path.join(f.stateHome, 'library-selection.json'), `${JSON.stringify({ selectionVersion: 1, root: library })}\n`);
  const configBefore = digest(path.join(library, 'skillshop-library.json'));
  const readmeBefore = digest(path.join(library, 'README.md'));
  const selectionBefore = digest(path.join(f.stateHome, 'library-selection.json'));
  try {
    const collision = run(f, ['download', '@alice/example'], remote.bare);
    assert.equal(collision.status, 1);
    assert.match(collision.stderr, /already exists as a personal skill/);
    const original = digest(path.join(source, 'SKILL.md'));
    runOk(f, ['download', '@alice/example', '--force'], remote.bare);
    assert.equal(digest(path.join(source, 'SKILL.md')).toString(), digest(path.join(remote.skillPath, 'SKILL.md')).toString());
    assert.deepEqual(digest(path.join(library, 'skillshop-library.json')), configBefore);
    assert.deepEqual(digest(path.join(library, 'README.md')), readmeBefore);
    assert.deepEqual(digest(path.join(f.stateHome, 'library-selection.json')), selectionBefore);
    assert.notDeepEqual(digest(path.join(source, 'SKILL.md')), original);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('invalid remote config, missing skills, symlinks and network failures preserve selected sources and outputs', () => {
  const f = fixture();
  const library = path.join(f.root, 'library');
  const source = path.join(library, 'skills', 'example');
  fs.mkdirSync(source, { recursive: true });
  fs.mkdirSync(f.stateHome, { recursive: true });
  fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  fs.writeFileSync(path.join(source, 'SKILL.md'), '---\nname: example\ndescription: Existing source.\n---\n\nKeep me.\n');
  fs.writeFileSync(path.join(f.stateHome, 'library-selection.json'), `${JSON.stringify({ selectionVersion: 1, root: library })}\n`);
  const outputPath = writeSkill(path.join(f.project, '.agents', 'skills'), 'example', '---\nname: example\ndescription: Existing install.\n---\n\nKeep me.\n');
  const protectedFiles = [path.join(library, 'skillshop-library.json'), path.join(source, 'SKILL.md'), path.join(f.stateHome, 'library-selection.json'), outputPath];
  const before = protectedFiles.map(digest);
  const invalidConfig = createRemote(path.join(f.root, 'invalid-fixture'), { config: { schemaVersion: 1, skillsDirectory: '../outside' } });
  const missingSkill = createRemote(path.join(f.root, 'missing-fixture'), { skillName: 'other' });
  const symlinkSkill = createRemote(path.join(f.root, 'symlink-fixture'), { symlinkSkillFile: true });
  try {
    for (const [repo, args, pattern] of [
      [invalidConfig.bare, ['download', '@alice/example', '--force'], /unsafe path/],
      [missingSkill.bare, ['download', '@alice/example', '--force'], /no skill named example/],
      [symlinkSkill.bare, ['download', '@alice/example', '--force'], /symlink, submodule/],
      [path.join(f.root, 'not-a-repository.git'), ['download', '@alice/example', '--force'], /Git ls-remote failed/]
    ]) {
      const result = run(f, args, repo);
      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, pattern);
      assert.deepEqual(protectedFiles.map(digest), before);
    }
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('default download of example creates a fresh source library without a demo collision', () => {
  const f = fixture();
  const remote = createRemote(f.root);
  try {
    runOk(f, ['download', '@alice/example'], remote.bare);
    const library = path.join(f.home, 'skillshop-library');
    assert.equal(digest(path.join(library, 'skills', 'example', 'SKILL.md')).toString(), digest(path.join(remote.skillPath, 'SKILL.md')).toString());
    assert.equal(Object.keys(JSON.parse(digest(path.join(library, 'skillshop-library-sources.json'))).skills).join(','), 'example');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('remote references require @, strip it only from the GitHub owner, and preserve camelCase names', () => {
  assert.deepEqual(parseGitHubSkillReference('@alice-dev/codeReview'), {
    owner: 'alice-dev',
    name: 'codeReview',
    repository: 'https://github.com/alice-dev/skillshop-library.git'
  });
  for (const reference of ['alice/codeReview', '@alice', '@/codeReview', '@alice/', '@@alice/codeReview', '@alice/code/review']) {
    assert.throws(() => parseGitHubSkillReference(reference), /prefix remote references with @|expected @<owner>\/<skill>/);
  }

  const f = fixture();
  const remote = createRemote(f.root, { skillName: 'codeReview' });
  try {
    for (const reference of ['alice/codeReview', '@alice', '@/codeReview', '@@alice/codeReview', '@alice/codeReview/extra']) {
      const rejected = run(f, ['download', reference], remote.bare);
      assert.equal(rejected.status, 1, `${reference}\n${rejected.stdout}\n${rejected.stderr}`);
      assert.match(rejected.stderr, /invalid GitHub skill reference|prefix remote references with @/);
      assert.equal(fs.existsSync(f.gitLog), false, `invalid download reached Git: ${reference}`);
      assert.equal(fs.existsSync(path.join(f.stateHome, 'library-selection.json')), false);
      assert.equal(fs.existsSync(path.join(f.home, 'skillshop-library')), false);
    }
    runOk(f, ['download', '@alice/codeReview'], remote.bare);
    const source = path.join(f.home, 'skillshop-library', 'skills', 'codeReview');
    assert.deepEqual(treeSnapshot(source), treeSnapshot(remote.skillPath));
    const gitCalls = fs.readFileSync(f.gitLog, 'utf8');
    assert.match(gitCalls, new RegExp(remote.bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(gitCalls, /@alice/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
