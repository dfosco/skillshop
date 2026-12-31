import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runCliResult(binary, cwd, args, env) {
  return spawnSync(binary, args, { cwd, env, encoding: 'utf8' });
}

function runCli(binary, cwd, args, env) {
  const result = runCliResult(binary, cwd, args, env);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function tree(root) {
  const result = [];
  const visit = (current, relative = '') => {
    const stat = fs.lstatSync(current);
    assert.equal(stat.isSymbolicLink(), false, `unexpected symlink: ${current}`);
    if (stat.isDirectory()) {
      result.push({ path: relative, kind: 'directory', mode: stat.mode & 0o777 });
      for (const name of fs.readdirSync(current).sort()) visit(path.join(current, name), relative ? `${relative}/${name}` : name);
      return;
    }
    assert.ok(stat.isFile(), `unexpected entry: ${current}`);
    result.push({ path: relative, kind: 'file', mode: stat.mode & 0o777, bytes: fs.readFileSync(current).toString('base64') });
  };
  visit(root);
  return result;
}

function writeSkillRepository(root) {
  const repo = path.join(root, 'source-repo');
  const skill = path.join(repo, 'skills', 'sample');
  fs.mkdirSync(path.join(skill, 'references', 'deep'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: sample\ndescription: Packaged consumer sample.\n---\n\nSource v1.\n');
  fs.writeFileSync(path.join(skill, '.hidden'), Buffer.from([0, 255, 1, 2, 0]));
  fs.writeFileSync(path.join(skill, 'references', 'deep', 'guide.bin'), Buffer.from([0, 255, 32, 128, 0, 10]));
  const script = path.join(skill, 'scripts', 'run.sh');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '#!/bin/sh\nprintf sample\\n\n');
  fs.chmodSync(script, 0o755);
  execFileSync('git', ['init', '-q', '--initial-branch=main'], { cwd: repo });
  execFileSync('git', ['-C', repo, 'add', '.']);
  execFileSync('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture']);
  const bare = path.join(root, 'remote.git');
  execFileSync('git', ['clone', '-q', '--bare', repo, bare]);
  return { bare, sourceSkill: skill };
}

function installGitShim(root, bare) {
  const shimDir = path.join(root, 'shim');
  fs.mkdirSync(shimDir);
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const shim = path.join(shimDir, 'git');
  fs.writeFileSync(shim, `#!/usr/bin/env node
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2).map((arg) => arg === 'https://github.com/alice/skillshop-library.git' ? process.env.FIXTURE_GIT_REMOTE : arg);
const result = spawnSync(${JSON.stringify(realGit)}, args, { stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);
`);
  fs.chmodSync(shim, 0o755);
  return shimDir;
}

function statIdentity(file) {
  const stat = fs.statSync(file);
  return { ino: stat.ino, mtimeMs: stat.mtimeMs, size: stat.size };
}

test('packed local dev dependency manages a plain personal folder across projects and global installs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-packed-library-'));
  const packageDir = path.join(root, 'package');
  const consumer = path.join(root, 'consumer');
  const home = path.join(root, 'home');
  const cache = path.join(root, 'npm-cache');
  const library = path.join(root, 'personal-library');
  const outside = path.join(root, 'outside');
  const projectA = path.join(root, 'project-a');
  const projectB = path.join(root, 'project-b');
  const fixture = writeSkillRepository(root);
  const shimDir = installGitShim(root, fixture.bare);
  for (const directory of [packageDir, consumer, home, cache, outside, projectA, projectB]) fs.mkdirSync(directory, { recursive: true });
  for (const project of [projectA, projectB]) execFileSync('git', ['init', '-q'], { cwd: project });
  const env = {
    ...process.env,
    HOME: home,
    SKILLSHOP_HOME: path.join(home, '.skillshop'),
    npm_config_cache: cache,
    npm_config_offline: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
    FIXTURE_GIT_REMOTE: fixture.bare,
    PATH: `${shimDir}:${process.env.PATH}`
  };

  try {
    const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(packageJson.scripts?.[hook], undefined);
    execFileSync('npm', ['pack', '--pack-destination', packageDir, '--ignore-scripts', '--silent'], { cwd: repositoryRoot, env, encoding: 'utf8' });
    const tarball = path.join(packageDir, `${packageJson.name}-${packageJson.version}.tgz`);
    fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ name: 'packed-library-consumer', version: '1.0.0', private: true }, null, 2));
    execFileSync('npm', ['install', '--save-dev', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarball], { cwd: consumer, env, stdio: 'pipe' });
    const binary = path.join(consumer, 'node_modules', '.bin', 'skillshop');
    const installedPackage = path.join(consumer, 'node_modules', 'skillshop');
    assert.equal(fs.realpathSync(binary), fs.realpathSync(path.join(installedPackage, 'src', 'cli.js')));
    assert.ok(fs.existsSync(path.join(installedPackage, 'templates', 'skillshop-library', 'README.md')));

    // Seed tracked bundled copies before personal-library setup. Initialization
    // must not migrate them; only explicit sync may adopt them.
    for (const project of [projectA, projectB]) {
      runCli(binary, project, ['install', 'changelog'], env);
      runCli(binary, project, ['install', 'one-shot'], env);
    }
    runCli(binary, projectA, ['--global', 'install', 'changelog'], env);
    const legacyChangelogTargets = [
      path.join(projectA, '.agents', 'skills', 'changelog'),
      path.join(projectB, '.agents', 'skills', 'changelog'),
      path.join(home, '.agents', 'skills', 'changelog')
    ];
    for (const target of legacyChangelogTargets) {
      fs.mkdirSync(path.join(target, 'references', 'deep'), { recursive: true });
      fs.mkdirSync(path.join(target, 'scripts'), { recursive: true });
      fs.writeFileSync(path.join(target, '.hidden-binary'), Buffer.from([0, 255, 1, 0, 128]));
      fs.writeFileSync(path.join(target, 'references', 'deep', 'guide.bin'), Buffer.from([4, 0, 200, 0, 17]));
      fs.writeFileSync(path.join(target, 'scripts', 'local-tool.sh'), '#!/bin/sh\nexit 0\n');
      fs.chmodSync(path.join(target, 'scripts', 'local-tool.sh'), 0o755);
    }
    const legacyOneShotA = path.join(projectA, '.agents', 'skills', 'one-shot');
    const legacyOneShotB = path.join(projectB, '.agents', 'skills', 'one-shot');
    const oneShotBeforeA = tree(legacyOneShotA);
    fs.writeFileSync(path.join(legacyOneShotB, 'SKILL.md'), '---\nname: one-shot\ndescription: Divergent bundled copy.\n---\n\nDivergent legacy copy.\n');
    const oneShotBeforeB = tree(legacyOneShotB);

    runCli(binary, outside, ['library', 'init', library], env);
    assert.ok(fs.existsSync(path.join(library, 'skillshop-library.json')));
    assert.ok(!fs.existsSync(path.join(library, 'package.json')), 'personal library initialization must not require npm metadata');
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'changelog')), 'library init must not migrate bundled installs');
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'one-shot')));
    runCli(binary, projectA, ['install', '@alice/sample'], env);
    runCli(binary, projectB, ['--global', 'install', '@alice/sample'], env);
    // Add a second project copy from the already downloaded personal source.
    runCli(binary, projectB, ['install', 'sample'], env);

    const source = path.join(library, 'skills', 'sample');
    const sourceTreeV1 = tree(source);
    for (const target of [
      path.join(projectA, '.agents', 'skills', 'sample'),
      path.join(projectB, '.agents', 'skills', 'sample'),
      path.join(home, '.agents', 'skills', 'sample')
    ]) assert.deepEqual(tree(target), sourceTreeV1);

    const firstAdoption = runCliResult(binary, outside, ['sync'], env);
    assert.equal(firstAdoption.status, 1, `${firstAdoption.stdout}\n${firstAdoption.stderr}`);
    assert.match(firstAdoption.stderr, /tracked legacy copies diverge/);
    const adoptedChangelog = path.join(library, 'skills', 'changelog');
    assert.ok(fs.existsSync(path.join(adoptedChangelog, 'SKILL.md')));
    for (const target of legacyChangelogTargets) assert.deepEqual(tree(target), tree(adoptedChangelog));
    assert.ok(!fs.existsSync(path.join(library, 'skills', 'one-shot')), 'divergent tracked copies must not be imported');
    assert.deepEqual(tree(legacyOneShotA), oneShotBeforeA);
    assert.deepEqual(tree(legacyOneShotB), oneShotBeforeB);

    fs.rmSync(legacyOneShotB, { recursive: true, force: true });
    fs.cpSync(legacyOneShotA, legacyOneShotB, { recursive: true });
    runCli(binary, outside, ['sync'], env);
    assert.deepEqual(tree(path.join(library, 'skills', 'one-shot')), tree(legacyOneShotA));

    fs.writeFileSync(path.join(source, 'SKILL.md'), '---\nname: sample\ndescription: Packaged consumer sample.\n---\n\nSource v2.\n');
    fs.rmSync(path.join(source, 'references'), { recursive: true });
    fs.writeFileSync(path.join(source, 'new.bin'), Buffer.from([0, 254, 0, 1, 128]));
    fs.chmodSync(path.join(source, 'scripts', 'run.sh'), 0o644);
    for (const target of [
      path.join(projectA, '.agents', 'skills', 'sample'),
      path.join(projectB, '.agents', 'skills', 'sample'),
      path.join(home, '.agents', 'skills', 'sample')
    ]) {
      fs.writeFileSync(path.join(target, 'SKILL.md'), 'divergent installed edit');
      fs.writeFileSync(path.join(target, 'stale-extra.txt'), 'remove on sync');
    }
    const unmanaged = path.join(projectA, '.agents', 'skills', 'unmanaged');
    fs.mkdirSync(unmanaged, { recursive: true });
    fs.writeFileSync(path.join(unmanaged, 'SKILL.md'), 'unmanaged');

    runCli(binary, outside, ['sync'], env);
    const sourceTreeV2 = tree(source);
    const managedTargets = [
      path.join(projectA, '.agents', 'skills', 'sample'),
      path.join(projectB, '.agents', 'skills', 'sample'),
      path.join(home, '.agents', 'skills', 'sample')
    ];
    for (const target of managedTargets) assert.deepEqual(tree(target), sourceTreeV2);
    assert.equal(fs.readFileSync(path.join(unmanaged, 'SKILL.md'), 'utf8'), 'unmanaged');

    const identities = managedTargets.map((target) => statIdentity(path.join(target, 'SKILL.md')));
    runCli(binary, outside, ['sync'], env);
    assert.deepEqual(managedTargets.map((target) => statIdentity(path.join(target, 'SKILL.md'))), identities, 'current sync should not rewrite installed files');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('packed CLI restores immutable project dependencies and exports the dependency API', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-packed-dependencies-'));
  const consumer = path.join(root, 'consumer');
  const home = path.join(root, 'home');
  const project = path.join(root, 'project');
  const fixture = writeSkillRepository(root);
  const shim = installGitShim(root, fixture.bare);
  for (const directory of [consumer, home, project]) fs.mkdirSync(directory);
  execFileSync('git', ['init', '-q'], { cwd: project });
  const env = { ...process.env, HOME: home, SKILLSHOP_HOME: path.join(home, '.skillshop'),
    npm_config_cache: path.join(root, 'npm-cache'), npm_config_offline: 'true', FIXTURE_GIT_REMOTE: fixture.bare,
    PATH: `${shim}:${process.env.PATH}` };
  try {
    const packed = JSON.parse(execFileSync('npm', ['pack', '--pack-destination', root, '--json', '--ignore-scripts'], { cwd: repositoryRoot, env, encoding: 'utf8' }))[0];
    const tarball = path.join(root, packed.filename);
    fs.writeFileSync(path.join(consumer, 'package.json'), '{"name":"packed-dependencies-consumer","private":true}');
    execFileSync('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball], { cwd: consumer, env, stdio: 'pipe' });
    const binary = path.join(consumer, 'node_modules', '.bin', 'skillshop');
    const commit = execFileSync('git', ['--git-dir', fixture.bare, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    runCli(binary, project, ['dependency', 'add', `@alice/sample@${commit}`], env);
    const lockFile = path.join(project, 'skillshop-lock.json');
    const lockBytes = fs.readFileSync(lockFile);
    const target = path.join(project, '.agents', 'skills', 'sample');
    assert.deepEqual(tree(target), tree(fixture.sourceSkill));
    assert.equal(JSON.parse(lockBytes).dependencies.sample.commit, commit);
    fs.rmSync(target, { recursive: true });
    runCli(binary, project, ['ci'], env);
    assert.deepEqual(tree(target), tree(fixture.sourceSkill));
    assert.deepEqual(fs.readFileSync(lockFile), lockBytes);
    const api = execFileSync(process.execPath, ['--input-type=module', '-e', 'import { installDependencies, updateDependencies } from "skillshop/dependencies"; console.log(typeof installDependencies, typeof updateDependencies);'], { cwd: consumer, env, encoding: 'utf8' });
    assert.match(api, /function function/);
    runCli(binary, project, ['dependency', 'remove', 'sample'], env);
    assert.equal(fs.existsSync(target), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(lockFile)).dependencies, {});
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
