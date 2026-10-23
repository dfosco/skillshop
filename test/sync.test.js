import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-sync-'));
  const home = path.join(root, 'home');
  const state = path.join(home, '.skillshop');
  const project = path.join(root, 'project');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(project, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: project });
  return { root, home, state, project, env: { ...process.env, HOME: home, SKILLSHOP_HOME: state } };
}

function run(f, args) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd: f.project, encoding: 'utf8', env: f.env });
}

function runAt(f, cwd, args) {
  return spawnSync(process.execPath, [cliPath, ...args], { cwd, encoding: 'utf8', env: f.env });
}

function runOk(f, args) {
  const result = run(f, args);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function writeSkill(directory, name, body) {
  const skill = path.join(directory, name);
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} personal skill.\n---\n\n${body}`);
  return skill;
}

function tree(root) {
  const entries = [];
  const visit = (directory, relative = '') => {
    const stat = fs.lstatSync(directory);
    assert.equal(stat.isSymbolicLink(), false, `symlink at ${directory}`);
    if (stat.isDirectory()) {
      entries.push({ path: relative, kind: 'directory', mode: stat.mode & 0o777 });
      for (const child of fs.readdirSync(directory).sort()) visit(path.join(directory, child), relative ? `${relative}/${child}` : child);
    } else {
      assert.equal(stat.isFile(), true, `non-regular entry at ${directory}`);
      entries.push({ path: relative, kind: 'file', mode: stat.mode & 0o777, bytes: fs.readFileSync(directory).toString('base64') });
    }
  };
  visit(root);
  return entries;
}

function installPersonalFixture(f) {
  const library = path.join(f.root, 'personal-library');
  fs.mkdirSync(path.join(library, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  const source = writeSkill(path.join(library, 'skills'), 'changelog', 'Initial source, same version.\n');
  fs.writeFileSync(path.join(library, 'skillshop-library-sources.json'), `${JSON.stringify({ schemaVersion: 1, skills: { changelog: {
    repository: 'https://github.com/alice/skillshop-library.git', commit: 'a'.repeat(40)
  } } }, null, 2)}\n`);
  fs.mkdirSync(path.join(source, 'references', 'nested'), { recursive: true });
  fs.writeFileSync(path.join(source, 'references', 'nested', 'guide.md'), 'Initial reference.\n');
  const script = path.join(source, 'scripts', 'run.sh');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '#!/bin/sh\nexit 0\n', { mode: 0o644 });
  fs.chmodSync(script, 0o644);
  return { library, source };
}

function statIdentity(filePath) {
  const stat = fs.statSync(filePath);
  return { ino: stat.ino, mtimeMs: stat.mtimeMs, mode: stat.mode & 0o777 };
}

test('sync repairs complete recorded local/global trees and is idempotent after switching libraries', () => {
  const f = fixture();
  const { library, source } = installPersonalFixture(f);
  const secondProject = path.join(f.root, 'second-project');
  const outsideProject = path.join(f.root, 'outside-cwd');
  fs.mkdirSync(secondProject, { recursive: true });
  fs.mkdirSync(outsideProject, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: secondProject });
  const localDirectory = path.join(f.project, '.agents', 'skills');
  const globalDirectory = path.join(f.home, '.agents', 'skills');
  const localUnmanaged = writeSkill(localDirectory, 'unmanaged-local', 'Leave local unmanaged content.\n');
  const globalUnmanaged = writeSkill(globalDirectory, 'unmanaged-global', 'Leave global unmanaged content.\n');
  try {
    runOk(f, ['library', 'init', library]);
    runOk(f, ['install', 'changelog']);
    const secondInstall = spawnSync(process.execPath, [cliPath, 'install', 'changelog'], { cwd: secondProject, encoding: 'utf8', env: f.env });
    assert.equal(secondInstall.status, 0, `${secondInstall.stdout}\n${secondInstall.stderr}`);
    runOk(f, ['--global', 'install', 'changelog']);
    const localTarget = path.join(localDirectory, 'changelog');
    const secondLocalTarget = path.join(secondProject, '.agents', 'skills', 'changelog');
    const globalTarget = path.join(globalDirectory, 'changelog');
    const localManifest = path.join(localTarget, 'SKILL.md');
    const globalManifest = path.join(globalTarget, 'SKILL.md');

    fs.appendFileSync(path.join(source, 'SKILL.md'), '\nEdited with unchanged metadata.\n');
    fs.rmSync(path.join(source, 'references', 'nested', 'guide.md'));
    fs.writeFileSync(path.join(source, 'references', 'binary.dat'), Buffer.from([0, 255, 1, 0, 128]));
    fs.chmodSync(path.join(source, 'scripts', 'run.sh'), 0o755);
    fs.writeFileSync(path.join(library, 'skillshop-library-sources.json'), `${JSON.stringify({ schemaVersion: 1, skills: { changelog: {
      repository: 'https://github.com/alice/skillshop-library.git', commit: 'b'.repeat(40)
    } } }, null, 2)}\n`);
    fs.writeFileSync(path.join(localTarget, 'stale-extra.md'), 'remove this stale installed file\n');
    fs.writeFileSync(path.join(secondLocalTarget, 'stale-extra.md'), 'remove this stale installed file\n');
    fs.writeFileSync(path.join(globalTarget, 'stale-extra.md'), 'remove this stale installed file\n');
    fs.appendFileSync(localManifest, '\nDiverged local installed edit.\n');
    fs.appendFileSync(path.join(secondLocalTarget, 'SKILL.md'), '\nDiverged second-project edit.\n');
    fs.appendFileSync(globalManifest, '\nDiverged global installed edit.\n');

    const alternate = path.join(f.root, 'alternate-library');
    fs.mkdirSync(path.join(alternate, 'skills'), { recursive: true });
    fs.writeFileSync(path.join(alternate, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
    writeSkill(path.join(alternate, 'skills'), 'other', 'An unrelated selected library.\n');
    runOk(f, ['library', 'init', alternate]);
    const outputResult = runAt(f, outsideProject, ['sync']);
    assert.equal(outputResult.status, 0, `${outputResult.stdout}\n${outputResult.stderr}`);
    const output = outputResult.stdout;
    assert.match(output, /3 updated/);
    assert.deepEqual(tree(localTarget), tree(source));
    assert.deepEqual(tree(secondLocalTarget), tree(source));
    assert.deepEqual(tree(globalTarget), tree(source));
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.project, '.skillshop-lock'), 'utf8')).skills.changelog.source.origin.commit, 'b'.repeat(40));
    assert.equal(JSON.parse(fs.readFileSync(path.join(f.state, 'global-skills.json'), 'utf8')).skills.changelog.copies[globalTarget].source.origin.commit, 'b'.repeat(40));
    assert.ok(!fs.existsSync(path.join(localTarget, 'stale-extra.md')));
    assert.ok(!fs.existsSync(path.join(secondLocalTarget, 'stale-extra.md')));
    assert.ok(!fs.existsSync(path.join(globalTarget, 'stale-extra.md')));
    assert.equal(fs.readFileSync(path.join(localUnmanaged, 'SKILL.md'), 'utf8').includes('Leave local unmanaged'), true);
    assert.equal(fs.readFileSync(path.join(globalUnmanaged, 'SKILL.md'), 'utf8').includes('Leave global unmanaged'), true);
    const localBefore = statIdentity(localManifest);
    const secondLocalManifest = path.join(secondLocalTarget, 'SKILL.md');
    const secondLocalBefore = statIdentity(secondLocalManifest);
    const globalBefore = statIdentity(globalManifest);
    const lockBefore = statIdentity(path.join(f.project, '.skillshop-lock'));
    const globalStateBefore = statIdentity(path.join(f.state, 'global-skills.json'));
    const currentResult = runAt(f, outsideProject, ['sync']);
    assert.equal(currentResult.status, 0, `${currentResult.stdout}\n${currentResult.stderr}`);
    assert.match(currentResult.stdout, /0 updated, 3 current/);
    assert.deepEqual(statIdentity(localManifest), localBefore);
    assert.deepEqual(statIdentity(secondLocalManifest), secondLocalBefore);
    assert.deepEqual(statIdentity(globalManifest), globalBefore);
    assert.deepEqual(statIdentity(path.join(f.project, '.skillshop-lock')), lockBefore);
    assert.deepEqual(statIdentity(path.join(f.state, 'global-skills.json')), globalStateBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('sync prunes missing destinations, preserves missing sources and reports unsafe partial failures', () => {
  const f = fixture();
  const { library, source } = installPersonalFixture(f);
  try {
    runOk(f, ['library', 'init', library]);
    runOk(f, ['install', 'changelog']);
    runOk(f, ['--global', 'install', 'changelog']);
    const localTarget = path.join(f.project, '.agents', 'skills', 'changelog');
    const globalTarget = path.join(f.home, '.agents', 'skills', 'changelog');
    fs.appendFileSync(path.join(source, 'SKILL.md'), '\nNew source revision.\n');
    fs.symlinkSync(path.join(f.root, 'outside'), path.join(localTarget, 'nested-unsafe-link'));
    const localBytesBefore = fs.readFileSync(path.join(localTarget, 'SKILL.md'));
    const partial = run(f, ['sync']);
    assert.equal(partial.status, 1);
    assert.match(partial.stderr, /1 failure/);
    assert.match(partial.stderr, /symlink/);
    assert.deepEqual(fs.readFileSync(path.join(localTarget, 'SKILL.md')), localBytesBefore);
    assert.equal(fs.readFileSync(path.join(globalTarget, 'SKILL.md'), 'utf8').includes('New source revision.'), true);
    assert.ok(fs.lstatSync(path.join(localTarget, 'nested-unsafe-link')).isSymbolicLink());

    fs.rmSync(path.join(localTarget, 'nested-unsafe-link'));
    fs.rmSync(path.join(library, 'skills', 'changelog'), { recursive: true, force: true });
    const missingSourceLocal = fs.readFileSync(path.join(localTarget, 'SKILL.md'));
    const missingSourceGlobal = fs.readFileSync(path.join(globalTarget, 'SKILL.md'));
    const missingSource = run(f, ['sync']);
    assert.equal(missingSource.status, 1);
    assert.match(missingSource.stderr, /recorded personal source for changelog is missing/);
    assert.deepEqual(fs.readFileSync(path.join(localTarget, 'SKILL.md')), missingSourceLocal);
    assert.deepEqual(fs.readFileSync(path.join(globalTarget, 'SKILL.md')), missingSourceGlobal);

    // A missing owned path is pruned from the project lock and never restored.
    // Recreate the source, then remove only the local destination before sync.
    const restoredSource = writeSkill(path.join(library, 'skills'), 'changelog', 'Restored source.\n');
    fs.mkdirSync(path.join(library, 'skills', 'changelog', 'scripts'), { recursive: true });
    runOk(f, ['library', 'init', library]);
    fs.rmSync(localTarget, { recursive: true, force: true });
    const prune = runOk(f, ['sync']);
    assert.match(prune, /missing project copy/);
    assert.ok(!fs.existsSync(localTarget));
    const lock = JSON.parse(fs.readFileSync(path.join(f.project, '.skillshop-lock'), 'utf8'));
    assert.equal(lock.skills.changelog, undefined);
    assert.ok(fs.existsSync(restoredSource));
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('update reports a missing recorded personal source instead of dereferencing null metadata', () => {
  const f = fixture();
  const { library } = installPersonalFixture(f);
  try {
    runOk(f, ['library', 'init', library]);
    runOk(f, ['install', 'changelog']);
    fs.rmSync(path.join(library, 'skills', 'changelog'), { recursive: true, force: true });
    const result = run(f, ['update', 'changelog']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /recorded personal source for changelog is missing/);
    assert.doesNotMatch(result.stderr, /Cannot read properties of null/);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('sync preserves unreadable global ownership bytes while reporting successful project work', () => {
  const f = fixture();
  const { library, source } = installPersonalFixture(f);
  try {
    runOk(f, ['library', 'init', library]);
    runOk(f, ['install', 'changelog']);
    const installed = path.join(f.project, '.agents', 'skills', 'changelog', 'SKILL.md');
    const globalManifest = path.join(f.state, 'global-skills.json');
    fs.mkdirSync(f.state, { recursive: true });
    fs.writeFileSync(globalManifest, 'malformed global ownership data must survive sync\n');
    const before = fs.readFileSync(globalManifest);
    fs.appendFileSync(path.join(source, 'SKILL.md'), '\nProject sync can still complete.\n');
    const result = run(f, ['sync']);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /1 updated/);
    assert.match(result.stderr, /sync completed with 1 failure/);
    assert.match(result.stderr, /global manifest: cannot parse/);
    assert.equal(fs.readFileSync(installed, 'utf8').includes('Project sync can still complete.'), true);
    assert.deepEqual(fs.readFileSync(globalManifest), before);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('recorded personal source path remains stable when skillsDirectory changes inside the same library', () => {
  const f = fixture();
  const library = path.join(f.root, 'path-stable-library');
  fs.mkdirSync(path.join(library, 'skills'), { recursive: true });
  const recordedSkill = writeSkill(path.join(library, 'skills'), 'changelog', 'Recorded location remains authoritative.\n');
  runOk(f, ['library', 'init', library]);
  try {
    runOk(f, ['install', 'changelog']);
    const output = path.join(f.project, '.agents', 'skills', 'changelog', 'SKILL.md');
    fs.mkdirSync(path.join(library, 'alternate'), { recursive: true });
    writeSkill(path.join(library, 'alternate'), 'changelog', 'Do not redirect this recorded install.\n');
    fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"alternate"}\n');
    fs.appendFileSync(path.join(recordedSkill, 'SKILL.md'), '\nEdited at the original source path.\n');

    const result = run(f, ['sync']);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(fs.readFileSync(output, 'utf8'), /Edited at the original source path/);
    assert.doesNotMatch(fs.readFileSync(output, 'utf8'), /Do not redirect/);
    const lock = JSON.parse(fs.readFileSync(path.join(f.project, '.skillshop-lock'), 'utf8'));
    assert.equal(lock.skills.changelog.source.skillDirectory, 'skills/changelog');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('explicit sync adopts agreeing tracked project and global copies from outside every project', () => {
  const f = fixture();
  const secondProject = path.join(f.root, 'second-project');
  const outside = path.join(f.root, 'outside');
  fs.mkdirSync(secondProject, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: secondProject });
  const library = path.join(f.root, 'adopted-library');
  const globalManifestPath = path.join(f.state, 'global-skills.json');
  try {
    runOk(f, ['install', 'changelog']);
    const second = runAt(f, secondProject, ['install', 'changelog']);
    assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
    runOk(f, ['--global', 'install', 'changelog']);

    const firstTarget = path.join(f.project, '.agents', 'skills', 'changelog');
    const secondTarget = path.join(secondProject, '.agents', 'skills', 'changelog');
    const globalTarget = path.join(f.home, '.agents', 'skills', 'changelog');
    const agreedTree = tree(firstTarget);
    assert.deepEqual(tree(secondTarget), agreedTree);
    assert.deepEqual(tree(globalTarget), agreedTree);
    runOk(f, ['library', 'init', library]);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')), 'init must not migrate tracked copies');

    const sync = runAt(f, outside, ['sync']);
    assert.equal(sync.status, 0, `${sync.stdout}\n${sync.stderr}`);
    const source = path.join(library, 'skills', 'changelog');
    assert.deepEqual(tree(source), agreedTree);
    for (const target of [firstTarget, secondTarget, globalTarget]) assert.deepEqual(tree(target), tree(source));
    const firstLock = JSON.parse(fs.readFileSync(path.join(f.project, '.skillshop-lock'), 'utf8'));
    const secondLock = JSON.parse(fs.readFileSync(path.join(secondProject, '.skillshop-lock'), 'utf8'));
    const globalLock = JSON.parse(fs.readFileSync(globalManifestPath, 'utf8'));
    for (const lock of [firstLock, secondLock]) {
      assert.equal(lock.skills.changelog.source.kind, 'personal-library');
      assert.equal(lock.skills.changelog.source.root, library);
      assert.equal(lock.skills.changelog.source.skillDirectory, 'skills/changelog');
    }
    assert.equal(globalLock.skills.changelog.copies[globalTarget].source.kind, 'personal-library');
    assert.equal(globalLock.skills.changelog.copies[globalTarget].source.root, library);

    const identities = [firstTarget, secondTarget, globalTarget].map((target) => statIdentity(path.join(target, 'SKILL.md')));
    const lockBytes = [path.join(f.project, '.skillshop-lock'), path.join(secondProject, '.skillshop-lock'), globalManifestPath]
      .map((filePath) => fs.readFileSync(filePath));
    const repeated = runAt(f, outside, ['sync']);
    assert.equal(repeated.status, 0, `${repeated.stdout}\n${repeated.stderr}`);
    assert.deepEqual([firstTarget, secondTarget, globalTarget].map((target) => statIdentity(path.join(target, 'SKILL.md'))), identities);
    assert.deepEqual([path.join(f.project, '.skillshop-lock'), path.join(secondProject, '.skillshop-lock'), globalManifestPath]
      .map((filePath) => fs.readFileSync(filePath)), lockBytes);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('sync does not adopt divergent, unknown-kind, or incompletely inventoried legacy copies', () => {
  const f = fixture();
  const secondProject = path.join(f.root, 'second-project');
  const outside = path.join(f.root, 'outside');
  fs.mkdirSync(secondProject, { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: secondProject });
  const library = path.join(f.root, 'conflict-library');
  try {
    runOk(f, ['install', 'changelog']);
    runOk(f, ['install', 'one-shot']);
    const second = runAt(f, secondProject, ['install', 'changelog']);
    assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
    const secondOneShot = runAt(f, secondProject, ['install', 'one-shot']);
    assert.equal(secondOneShot.status, 0, `${secondOneShot.stdout}\n${secondOneShot.stderr}`);
    const firstTarget = path.join(f.project, '.agents', 'skills', 'one-shot');
    const secondTarget = path.join(secondProject, '.agents', 'skills', 'one-shot');
    const firstLockPath = path.join(f.project, '.skillshop-lock');
    const secondLockPath = path.join(secondProject, '.skillshop-lock');
    fs.appendFileSync(path.join(secondTarget, 'SKILL.md'), '\nDivergent legacy edit.\n');

    const firstLock = JSON.parse(fs.readFileSync(firstLockPath, 'utf8'));
    firstLock.skills.changelog.source = { kind: 'future-installer', id: 'leave-me-alone' };
    fs.writeFileSync(firstLockPath, `${JSON.stringify(firstLock, null, 2)}\n`);
    const firstTreeBefore = tree(firstTarget);
    const secondTreeBefore = tree(secondTarget);
    const firstUnknownEntryBefore = JSON.parse(fs.readFileSync(firstLockPath, 'utf8')).skills.changelog;
    const secondChangelogEntryBefore = JSON.parse(fs.readFileSync(secondLockPath, 'utf8')).skills.changelog;
    runOk(f, ['library', 'init', library]);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));

    const sync = runAt(f, outside, ['sync']);
    assert.equal(sync.status, 1, `${sync.stdout}\n${sync.stderr}`);
    assert.match(sync.stderr, /unknown source kind/);
    assert.match(sync.stderr, /tracked legacy copies diverge/);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));
    assert.deepEqual(tree(firstTarget), firstTreeBefore);
    assert.deepEqual(tree(secondTarget), secondTreeBefore);
    assert.deepEqual(JSON.parse(fs.readFileSync(firstLockPath, 'utf8')).skills.changelog, firstUnknownEntryBefore);
    assert.deepEqual(JSON.parse(fs.readFileSync(secondLockPath, 'utf8')).skills.changelog, secondChangelogEntryBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('existing selected source wins over legacy copies and v1 paths are normalized during adoption', () => {
  const f = fixture();
  const library = path.join(f.root, 'source-wins-library');
  const secondProject = path.join(f.root, 'second-project');
  fs.mkdirSync(secondProject, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: secondProject });
  try {
    runOk(f, ['install', 'changelog']);
    const second = runAt(f, secondProject, ['install', 'changelog']);
    assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
    const target = path.join(f.project, '.agents', 'skills', 'changelog');
    const secondTarget = path.join(secondProject, '.agents', 'skills', 'changelog');
    const sourceDir = writeSkill(path.join(library, 'skills'), 'changelog', 'Selected personal source wins.\n');
    runOk(f, ['library', 'init', library]);

    const lockPath = path.join(f.project, '.skillshop-lock');
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    lock.lockfileVersion = 1;
    lock.skills.changelog.path = lock.skills.changelog.paths[0];
    delete lock.skills.changelog.paths;
    fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
    const sync = run(f, ['sync']);
    assert.equal(sync.status, 0, `${sync.stdout}\n${sync.stderr}`);
    for (const installed of [target, secondTarget]) {
      assert.deepEqual(tree(installed), tree(sourceDir));
      assert.match(fs.readFileSync(path.join(installed, 'SKILL.md'), 'utf8'), /Selected personal source wins/);
    }
    const upgradedLock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.equal(upgradedLock.lockfileVersion, 2);
    assert.equal(upgradedLock.skills.changelog.source.skillDirectory, 'skills/changelog');
    assert.ok(Array.isArray(upgradedLock.skills.changelog.paths));
    assert.equal(upgradedLock.skills.changelog.path, undefined);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('legacy adoption uses the selected root while recorded personal copies keep their own source root', () => {
  const f = fixture();
  const secondProject = path.join(f.root, 'second-project');
  const originalLibrary = path.join(f.root, 'original-library');
  const newlySelectedLibrary = path.join(f.root, 'new-selection');
  fs.mkdirSync(secondProject, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: secondProject });
  try {
    runOk(f, ['install', 'changelog']);
    const secondBundle = runAt(f, secondProject, ['install', 'changelog']);
    assert.equal(secondBundle.status, 0, `${secondBundle.stdout}\n${secondBundle.stderr}`);
    writeSkill(path.join(originalLibrary, 'skills'), 'changelog', 'Original tracked personal root.\n');
    runOk(f, ['library', 'init', originalLibrary]);
    runOk(f, ['install', 'changelog']);
    const originalSource = tree(path.join(originalLibrary, 'skills', 'changelog'));
    runOk(f, ['library', 'init', newlySelectedLibrary]);

    const result = runAt(f, f.root, ['sync']);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const originalTarget = path.join(f.project, '.agents', 'skills', 'changelog');
    const importedTarget = path.join(secondProject, '.agents', 'skills', 'changelog');
    assert.deepEqual(tree(originalTarget), originalSource);
    assert.ok(fs.existsSync(path.join(newlySelectedLibrary, 'skills', 'changelog')));
    assert.deepEqual(tree(importedTarget), tree(path.join(newlySelectedLibrary, 'skills', 'changelog')));
    assert.notDeepEqual(tree(importedTarget), originalSource);
    const firstLock = JSON.parse(fs.readFileSync(path.join(f.project, '.skillshop-lock'), 'utf8'));
    assert.equal(firstLock.skills.changelog.source.root, originalLibrary);
    const secondLock = JSON.parse(fs.readFileSync(path.join(secondProject, '.skillshop-lock'), 'utf8'));
    assert.equal(secondLock.skills.changelog.source.root, newlySelectedLibrary);
    assert.equal(secondLock.skills.changelog.source.skillDirectory, 'skills/changelog');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('malformed global ownership blocks missing-source adoption without changing project evidence', () => {
  const f = fixture();
  const library = path.join(f.root, 'incomplete-library');
  try {
    runOk(f, ['install', 'changelog']);
    const target = path.join(f.project, '.agents', 'skills', 'changelog');
    const lockPath = path.join(f.project, '.skillshop-lock');
    runOk(f, ['library', 'init', library]);
    const globalPath = path.join(f.state, 'global-skills.json');
    fs.writeFileSync(globalPath, `${JSON.stringify({ lockfileVersion: 2, registry: 'local', skills: 42 }, null, 2)}\n`);
    const targetBefore = tree(target);
    const entryBefore = JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills.changelog;
    const globalBefore = fs.readFileSync(globalPath);

    const result = run(f, ['sync']);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /global manifest: .*not a supported skillshop global manifest/);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));
    assert.deepEqual(tree(target), targetBefore);
    assert.deepEqual(JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills.changelog, entryBefore);
    assert.deepEqual(fs.readFileSync(globalPath), globalBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('malformed project ownership shape blocks missing-source adoption and preserves its bytes', () => {
  const f = fixture();
  const library = path.join(f.root, 'malformed-project-library');
  const malformedProject = path.join(f.root, 'malformed-project');
  fs.mkdirSync(malformedProject, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: malformedProject });
  try {
    runOk(f, ['install', 'changelog']);
    const target = path.join(f.project, '.agents', 'skills', 'changelog');
    const lockPath = path.join(f.project, '.skillshop-lock');
    runOk(f, ['library', 'init', library]);
    const malformedLockPath = path.join(malformedProject, '.skillshop-lock');
    fs.writeFileSync(malformedLockPath, `${JSON.stringify({ lockfileVersion: 2, registry: 'local', skills: 42 }, null, 2)}\n`);
    const malformedLockBefore = fs.readFileSync(malformedLockPath);
    const targetBefore = tree(target);
    const lockBefore = fs.readFileSync(lockPath);
    fs.writeFileSync(path.join(f.state, 'repositories.json'), `${JSON.stringify({ registryVersion: 1, repositories: [malformedProject] }, null, 2)}\n`);

    const result = run(f, ['sync']);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /project .* is not a supported skillshop lockfile/);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));
    assert.deepEqual(tree(target), targetBefore);
    assert.deepEqual(fs.readFileSync(lockPath), lockBefore);
    assert.deepEqual(fs.readFileSync(malformedLockPath), malformedLockBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('legacy sync without a selected library leaves tracked bundle copies and ownership untouched', () => {
  const f = fixture();
  try {
    runOk(f, ['install', 'changelog']);
    const target = path.join(f.project, '.agents', 'skills', 'changelog');
    const lockPath = path.join(f.project, '.skillshop-lock');
    const targetBefore = tree(target);
    const lockBefore = fs.readFileSync(lockPath);

    const result = run(f, ['sync']);
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /select a personal library .* before adopting legacy copies/);
    assert.deepEqual(tree(target), targetBefore);
    assert.deepEqual(fs.readFileSync(lockPath), lockBefore);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('legacy sync rejects dangling target links and prunes missing destinations without resurrection', () => {
  const f = fixture();
  const library = path.join(f.root, 'legacy-target-library');
  try {
    runOk(f, ['install', 'changelog']);
    runOk(f, ['library', 'init', library]);
    const target = path.join(f.project, '.agents', 'skills', 'changelog');
    const lockPath = path.join(f.project, '.skillshop-lock');
    const outside = path.join(f.root, 'outside-missing-skill');
    fs.rmSync(target, { recursive: true, force: true });
    fs.symlinkSync(outside, target, 'dir');
    const linkBefore = fs.readlinkSync(target);
    const entryBefore = JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills.changelog;

    const unsafe = run(f, ['sync']);
    assert.equal(unsafe.status, 1, `${unsafe.stdout}\n${unsafe.stderr}`);
    assert.match(unsafe.stderr, /symlink/);
    assert.deepEqual(fs.readlinkSync(target), linkBefore);
    assert.deepEqual(JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills.changelog, entryBefore);
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));

    fs.rmSync(target);
    const missing = run(f, ['sync']);
    assert.equal(missing.status, 0, `${missing.stdout}\n${missing.stderr}`);
    assert.match(missing.stdout, /missing project copy/);
    assert.ok(!fs.existsSync(target), 'missing legacy output must not be recreated');
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')));
    assert.equal(JSON.parse(fs.readFileSync(lockPath, 'utf8')).skills.changelog, undefined);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('late adoption copy failure is reported and does not stamp shared local ownership', () => {
  const f = fixture();
  const library = path.join(f.root, 'late-failure-library');
  const preload = path.join(f.root, 'inject-sync-failure.cjs');
  try {
    fs.mkdirSync(f.state, { recursive: true });
    fs.writeFileSync(path.join(f.state, 'config.json'), JSON.stringify({ configVersion: 1, agents: ['codex', 'copilot'] }));
    runOk(f, ['install', 'one-shot']);
    const firstTarget = path.join(fs.realpathSync(f.project), '.agents', 'skills', 'one-shot');
    const lateTarget = path.join(fs.realpathSync(f.project), '.github', 'skills', 'one-shot');
    const initialLockPath = path.join(f.project, '.skillshop-lock');
    const initialLock = JSON.parse(fs.readFileSync(initialLockPath, 'utf8'));
    assert.equal(initialLock.skills['one-shot'].paths.length, 2);
    const originalPaths = [...initialLock.skills['one-shot'].paths];
    runOk(f, ['library', 'init', library]);
    const syncLockPath = path.join(f.project, '.skillshop-lock');

    fs.writeFileSync(preload, [
      "const fs = require('node:fs');",
      'const rename = fs.renameSync;',
      `const libraryTarget = ${JSON.stringify(path.join(library, 'skills', 'one-shot'))};`,
      `const lateTarget = ${JSON.stringify(lateTarget)};`,
      `const lateManifest = ${JSON.stringify(path.join(lateTarget, 'SKILL.md'))};`,
      'fs.renameSync = function(from, to) {',
      '  if (to === libraryTarget) fs.appendFileSync(lateManifest, "\\nInjected late target edit.\\n");',
      '  if (from === lateTarget) throw new Error("injected late copy rename failure");',
      '  return rename.call(this, from, to);',
      '};',
      ''
    ].join('\n'));
    const env = { ...f.env, NODE_OPTIONS: `--require ${preload}` };
    const result = spawnSync(process.execPath, [cliPath, 'sync'], { cwd: f.project, encoding: 'utf8', env });
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /injected late copy rename failure/);
    assert.match(result.stderr, /sync completed with 1 failure/);
    assert.equal(fs.existsSync(path.join(library, 'skills', 'one-shot')), true, 'successful source import must be retained');
    assert.equal(fs.readFileSync(path.join(firstTarget, 'SKILL.md'), 'utf8').includes('Injected late target edit.'), false);
    assert.equal(fs.readFileSync(path.join(lateTarget, 'SKILL.md'), 'utf8').includes('Injected late target edit.'), true);
    const after = JSON.parse(fs.readFileSync(syncLockPath, 'utf8'));
    assert.deepEqual(after.skills['one-shot'].paths, originalPaths);
    assert.notEqual(after.skills['one-shot'].source?.kind, 'personal-library', 'a partial multi-target adoption must not claim shared provenance');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
