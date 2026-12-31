import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { projectManifest, globalManifest, readProjectState, readGlobalState, seedLegacyProject } from './helpers/installation-state.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createRepository(name = 'skillshop-upgrade-project') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  execFileSync('git', ['init', '-q'], { cwd: root });
  return root;
}

function copyPackage(destination, { packageVersion, skillVersions = {} } = {}) {
  fs.mkdirSync(destination, { recursive: true });
  for (const directory of ['src', 'agents-content', 'skills-content', 'templates']) {
    fs.cpSync(path.join(repositoryRoot, directory), path.join(destination, directory), { recursive: true });
  }
  const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
  if (packageVersion) packageJson.version = packageVersion;
  fs.writeFileSync(path.join(destination, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);

  for (const [name, version] of Object.entries(skillVersions)) {
    const manifestPath = path.join(destination, 'skills-content', name, 'SKILL.md');
    let contents = fs.readFileSync(manifestPath, 'utf8');
    contents = contents.replace(/^  version: .*$/m, `  version: "${version}"`);
    fs.writeFileSync(manifestPath, contents);
  }
}

function makePackagePair(root) {
  const oldPackage = path.join(root, 'old-skillshop');
  const freshPackage = path.join(root, 'fresh-skillshop');
  copyPackage(oldPackage, {
    packageVersion: '2.1.0',
    skillVersions: { skillshop: '2026.10.2', changelog: '2026.8.29' }
  });
  copyPackage(freshPackage, { packageVersion: '2.1.1' });
  const freshRuntimePath = path.join(freshPackage, 'src', 'legacy-cli.js');
  const freshRuntime = fs.readFileSync(freshRuntimePath, 'utf8');
  fs.writeFileSync(
    freshRuntimePath,
    freshRuntime.replace('function refreshManagedCopies(scope) {', "function refreshManagedCopies(scope) {\n  console.log('fresh-runtime-only-marker');")
  );
  return { oldPackage, freshPackage };
}

function installFixtureNpm(root) {
  const bin = path.join(root, 'fake-bin');
  const npmPath = path.join(bin, 'npm');
  const npmLog = path.join(root, 'npm-log.jsonl');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(npmPath, `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_NPM_LOG, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
if (args[0] === 'root' && args[1] === '--global') {
  process.stdout.write(process.env.FAKE_GLOBAL_ROOT + '\\n');
  process.exit(0);
}
if (args[0] !== 'install' || !args.includes('skillshop@latest')) {
  process.stderr.write('unexpected npm invocation: ' + JSON.stringify(args) + '\\n');
  process.exit(64);
}
if (process.env.FAKE_NPM_FAIL === '1') {
  process.stderr.write('simulated npm install failure\\n');
  process.exit(23);
}
const global = args.includes('--global');
const prefixIndex = args.indexOf('--prefix');
const prefix = prefixIndex === -1 ? null : args[prefixIndex + 1];
const moduleRoot = global
  ? path.join(prefix || process.env.FAKE_GLOBAL_PREFIX, 'lib', 'node_modules')
  : path.join(process.cwd(), 'node_modules');
if (!global) {
  const manifestPath = path.join(process.cwd(), 'package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const section = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
    .find((key) => Object.hasOwn(manifest[key] || {}, 'skillshop'));
  if (!section) process.exit(65);
  manifest[section].skillshop = '^2.1.1';
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\\n');
}
const target = path.join(moduleRoot, 'skillshop');
fs.rmSync(target, { recursive: true, force: true });
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.cpSync(process.env.FAKE_UPGRADE_PACKAGE, target, { recursive: true });
if (process.env.FAKE_OMIT_FRESH_CLI === '1') fs.rmSync(path.join(target, 'src', 'cli.js'));
if (process.env.FAKE_FRESH_CLI_FAIL === '1') {
  fs.writeFileSync(path.join(target, 'src', 'cli.js'), 'process.exit(37);\\n');
}
`);
  fs.chmodSync(npmPath, 0o755);
  return { bin, npmLog };
}

function fixtureEnv(root, options = {}) {
  const home = options.home ?? path.join(root, 'home');
  const skillshopHome = options.skillshopHome ?? path.join(home, '.skillshop');
  const globalPrefix = options.globalPrefix ?? path.join(root, 'npm-prefix');
  const globalRoot = path.join(globalPrefix, 'lib', 'node_modules');
  const { bin, npmLog } = options.npm ?? installFixtureNpm(root);
  fs.mkdirSync(home, { recursive: true });
  return {
    home,
    skillshopHome,
    globalPrefix,
    globalRoot,
    npmLog,
    env: {
      ...process.env,
      HOME: home,
      SKILLSHOP_HOME: skillshopHome,
      FAKE_GLOBAL_ROOT: globalRoot,
      FAKE_GLOBAL_PREFIX: globalPrefix,
      FAKE_NPM_LOG: npmLog,
      PATH: `${bin}:${process.env.PATH}`,
      ...options.env
    }
  };
}

function invoke(packageRoot, cwd, args, env) {
  return spawnSync(process.execPath, [path.join(packageRoot, 'src', 'cli.js'), ...args], {
    cwd,
    encoding: 'utf8',
    env
  });
}

function invokeOk(packageRoot, cwd, args, env) {
  const result = invoke(packageRoot, cwd, args, env);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function writeSkillBody(skillPath, body) {
  const manifestPath = path.join(skillPath, 'SKILL.md');
  const contents = fs.readFileSync(manifestPath, 'utf8');
  const marker = contents.indexOf('\n---', 4);
  assert.notEqual(marker, -1, manifestPath);
  const bodyStart = contents.indexOf('\n', marker + 4);
  fs.writeFileSync(manifestPath, `${contents.slice(0, bodyStart + 1)}\n${body}\n`);
}

function versionOf(skillPath) {
  const contents = fs.readFileSync(path.join(skillPath, 'SKILL.md'), 'utf8');
  return contents.match(/^  version: "([^"]+)"$/m)?.[1];
}

function installProjectSkills(packageRoot, project, env, names = ['changelog', 'one-shot', 'grilling']) {
  for (const name of names) invokeOk(packageRoot, project, [name], env);
}

test('project-local upgrade updates its owning npm dependency and only its changed-version managed copies', (t) => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-local-'));
  const { oldPackage, freshPackage } = makePackagePair(fixtureRoot);
  const project = createRepository('skillshop-local-consumer');
  const otherProject = createRepository('skillshop-other-registered');
  const setup = fixtureEnv(fixtureRoot);
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };
  const packageJson = {
    name: 'local-consumer',
    version: '1.0.0',
    dependencies: { 'other-tool': '^4.0.0' },
    devDependencies: { skillshop: '^2.1.0', 'dev-tool': '^3.0.0' }
  };

  try {
    fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
    copyPackage(path.join(project, 'node_modules', 'skillshop'), { packageVersion: '2.1.0', skillVersions: { skillshop: '2026.10.2', changelog: '2026.8.29' } });
    const oldInstalled = path.join(project, 'node_modules', 'skillshop');
    installProjectSkills(oldInstalled, project, env);
    invokeOk(oldInstalled, otherProject, ['changelog'], env);
    invokeOk(oldInstalled, project, ['changelog', '--global'], env);

    seedLegacyProject(project, readProjectState(project));
    const legacyLockPath = path.join(project, '.skillshop-lock');
    assert.ok(fs.existsSync(legacyLockPath));
    fs.writeFileSync(path.join(project, '.git', 'info', 'exclude'), '# personal rules\n/personal\n# >>> skillshop managed dependencies >>>\n/.skillshop-lock\n/.agents/skills/changelog/\n# <<< skillshop managed dependencies <<<\n');
    const lockPath = projectManifest(project);
    const otherLockPath = projectManifest(otherProject);
    const otherLockBefore = fs.readFileSync(otherLockPath);
    const globalManifestPath = globalManifest(setup.home);
    const globalManifestBefore = fs.readFileSync(globalManifestPath);
    const deletedPath = path.join(project, '.agents', 'skills', 'grilling');
    fs.rmSync(deletedPath, { recursive: true, force: true });
    const unmanagedPath = path.join(project, '.agents', 'skills', 'imported-snapshot');
    fs.mkdirSync(unmanagedPath, { recursive: true });
    fs.writeFileSync(path.join(unmanagedPath, 'SKILL.md'), 'Imported snapshot; never managed.\n');

    const unchangedPath = path.join(project, '.agents', 'skills', 'one-shot');
    writeSkillBody(unchangedPath, 'Local one-shot body must survive the same bundled version.');
    const projectInstructions = path.join(project, 'AGENTS.md');
    const template = path.join(project, '.agents', 'instructions', 'AGENTS.template.md');
    fs.mkdirSync(path.dirname(template), { recursive: true });
    fs.writeFileSync(projectInstructions, 'User-authored instructions.\n');
    fs.writeFileSync(template, '# Project only\n');
    const instructionsBefore = fs.readFileSync(projectInstructions);
    const templateBefore = fs.readFileSync(template);

    const result = invoke(oldInstalled, project, ['upgrade'], env);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /fresh-runtime-only-marker/);
    assert.equal(fs.existsSync(legacyLockPath), false);
    assert.equal(spawnSync('git', ['check-ignore', '-q', '.agents/skills/.skillshop-lock'], { cwd: project }).status, 0);
    assert.match(fs.readFileSync(path.join(project, '.git', 'info', 'exclude'), 'utf8'), /# personal rules\n\/personal/);
    assert.match(result.stdout, /Refreshed Skillshop-managed copies for local scope/);
    assert.equal(fs.readFileSync(path.join(project, 'package.json'), 'utf8').includes('"dependencies": {\n    "other-tool": "^4.0.0"'), true);
    const updatedManifest = readJson(path.join(project, 'package.json'));
    assert.equal(updatedManifest.devDependencies.skillshop, '^2.1.1');
    assert.equal(updatedManifest.devDependencies['dev-tool'], '^3.0.0');
    assert.equal(updatedManifest.dependencies.skillshop, undefined);

    const changelogPath = path.join(project, '.agents', 'skills', 'changelog');
    const skillshopPath = path.join(project, '.agents', 'skills', 'skillshop');
    assert.equal(versionOf(changelogPath), '2026.8.30');
    assert.equal(versionOf(skillshopPath), versionOf(path.join(freshPackage, 'skills-content', 'skillshop')));
    assert.match(fs.readFileSync(path.join(skillshopPath, 'SKILL.md'), 'utf8'), /## Upgrade Skillshop/);
    assert.match(fs.readFileSync(path.join(unchangedPath, 'SKILL.md'), 'utf8'), /Local one-shot body must survive/);
    assert.ok(!fs.existsSync(deletedPath));
    assert.equal(readJson(lockPath).skills.grilling, undefined);
    assert.equal(fs.readFileSync(path.join(unmanagedPath, 'SKILL.md'), 'utf8'), 'Imported snapshot; never managed.\n');
    assert.deepEqual(fs.readFileSync(projectInstructions), instructionsBefore);
    assert.deepEqual(fs.readFileSync(template), templateBefore);
    assert.deepEqual(fs.readFileSync(otherLockPath), otherLockBefore);
    assert.deepEqual(fs.readFileSync(globalManifestPath), globalManifestBefore);

    const calls = fs.readFileSync(setup.npmLog, 'utf8').trim().split('\n').map(JSON.parse);
    const installCall = calls.find(({ args }) => args[0] === 'install');
    assert.deepEqual(installCall.args, ['install', '--save-dev', 'skillshop@latest']);
    assert.equal(installCall.cwd, fs.realpathSync(project));
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(otherProject, { recursive: true, force: true });
  }
});

test('global upgrade uses the invoked npm prefix and refreshes only recorded global and registered project copies', (t) => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-global-'));
  const { oldPackage, freshPackage } = makePackagePair(fixtureRoot);
  const setup = fixtureEnv(fixtureRoot);
  const globalPackage = path.join(setup.globalRoot, 'skillshop');
  const registeredProject = createRepository('skillshop-registered-project');
  const unrelatedProject = createRepository('skillshop-unrelated-consumer');
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };

  try {
    copyPackage(globalPackage, { packageVersion: '2.1.0', skillVersions: { skillshop: '2026.10.2', changelog: '2026.8.29' } });
    installProjectSkills(globalPackage, registeredProject, env);
    invokeOk(globalPackage, registeredProject, ['skillshop', '--global'], env);
    invokeOk(globalPackage, registeredProject, ['changelog', '--global'], env);
    invokeOk(globalPackage, registeredProject, ['one-shot', '--global'], env);
    invokeOk(globalPackage, registeredProject, ['grilling', '--global'], env);
    invokeOk(globalPackage, registeredProject, ['alias', 'notes', 'changelog', '--local'], env);
    invokeOk(globalPackage, registeredProject, ['alias', 'notes', 'changelog', '--global'], env);

    const globalSkills = path.join(setup.home, '.agents', 'skills');
    const aliasManifests = [
      path.join(globalSkills, 'notes', 'SKILL.md'),
      path.join(registeredProject, '.agents', 'skills', 'notes', 'SKILL.md')
    ];
    const aliasContents = aliasManifests.map((file) => fs.readFileSync(file, 'utf8'));
    const globalUnchanged = path.join(globalSkills, 'one-shot');
    writeSkillBody(globalUnchanged, 'Global local body survives because the version is unchanged.');
    const globalDeleted = path.join(globalSkills, 'grilling');
    fs.rmSync(globalDeleted, { recursive: true, force: true });
    const localDeleted = path.join(registeredProject, '.agents', 'skills', 'grilling');
    fs.rmSync(localDeleted, { recursive: true, force: true });

    const unmanagedGlobal = path.join(globalSkills, 'imported-snapshot');
    fs.mkdirSync(unmanagedGlobal, { recursive: true });
    fs.writeFileSync(path.join(unmanagedGlobal, 'SKILL.md'), 'Unmanaged global snapshot.\n');
    const unmanagedLocal = path.join(registeredProject, '.agents', 'skills', 'imported-snapshot');
    fs.mkdirSync(unmanagedLocal, { recursive: true });
    fs.writeFileSync(path.join(unmanagedLocal, 'SKILL.md'), 'Unmanaged project snapshot.\n');
    const projectInstructions = path.join(registeredProject, 'AGENTS.md');
    const sourceTemplate = path.join(registeredProject, '.agents', 'instructions', 'AGENTS.template.md');
    fs.mkdirSync(path.dirname(sourceTemplate), { recursive: true });
    fs.writeFileSync(projectInstructions, 'Project AGENTS output must not change.\n');
    fs.writeFileSync(sourceTemplate, '# Project source stays unchanged\n');
    const instructionsBefore = fs.readFileSync(projectInstructions);
    const templateBefore = fs.readFileSync(sourceTemplate);

    const unrelatedManifest = {
      name: 'unrelated-consumer',
      version: '1.0.0',
      dependencies: { 'other-tool': '^4.0.0' }
    };
    fs.writeFileSync(path.join(unrelatedProject, 'package.json'), `${JSON.stringify(unrelatedManifest, null, 2)}\n`);
    const unrelatedBefore = fs.readFileSync(path.join(unrelatedProject, 'package.json'));
    const globalLegacyPath = path.join(setup.skillshopHome, 'global-skills.json');
    fs.writeFileSync(globalLegacyPath, JSON.stringify(readGlobalState(setup.home)));
    fs.rmSync(globalManifest(setup.home));
    seedLegacyProject(registeredProject, readProjectState(registeredProject));
    const result = invoke(globalPackage, unrelatedProject, ['upgrade'], env);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(fs.existsSync(globalLegacyPath), false);
    assert.equal(fs.existsSync(path.join(registeredProject, '.skillshop-lock')), false);
    assert.match(result.stdout, /fresh-runtime-only-marker/);
    assert.match(result.stdout, /Refreshed Skillshop-managed copies for global scope/);
    assert.deepEqual(fs.readFileSync(path.join(unrelatedProject, 'package.json')), unrelatedBefore);

    assert.equal(versionOf(path.join(globalSkills, 'changelog')), '2026.8.30');
    const freshSkillshopVersion = versionOf(path.join(freshPackage, 'skills-content', 'skillshop'));
    assert.equal(versionOf(path.join(globalSkills, 'skillshop')), freshSkillshopVersion);
    assert.match(fs.readFileSync(path.join(globalSkills, 'skillshop', 'SKILL.md'), 'utf8'), /## Upgrade Skillshop/);
    assert.match(fs.readFileSync(path.join(globalUnchanged, 'SKILL.md'), 'utf8'), /Global local body survives/);
    assert.ok(!fs.existsSync(globalDeleted));
    assert.equal(readJson(globalManifest(setup.home)).skills.grilling, undefined);
    assert.equal(fs.readFileSync(path.join(unmanagedGlobal, 'SKILL.md'), 'utf8'), 'Unmanaged global snapshot.\n');

    const projectLock = readJson(projectManifest(registeredProject));
    assert.equal(projectLock.skills.grilling, undefined);
    assert.equal(versionOf(path.join(registeredProject, '.agents', 'skills', 'changelog')), '2026.8.30');
    assert.equal(versionOf(path.join(registeredProject, '.agents', 'skills', 'skillshop')), freshSkillshopVersion);
    assert.deepEqual(aliasManifests.map((file) => fs.readFileSync(file, 'utf8')), aliasContents);
    assert.equal(fs.readFileSync(path.join(unmanagedLocal, 'SKILL.md'), 'utf8'), 'Unmanaged project snapshot.\n');
    assert.deepEqual(fs.readFileSync(projectInstructions), instructionsBefore);
    assert.deepEqual(fs.readFileSync(sourceTemplate), templateBefore);

    const calls = fs.readFileSync(setup.npmLog, 'utf8').trim().split('\n').map(JSON.parse);
    const installCall = calls.find(({ args }) => args[0] === 'install');
    assert.deepEqual(installCall.args, ['install', '--global', '--prefix', setup.globalPrefix, 'skillshop@latest']);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(registeredProject, { recursive: true, force: true });
    fs.rmSync(unrelatedProject, { recursive: true, force: true });
  }
});

test('npm upgrade leaves personal-library copies with bundled skill names untouched', (t) => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-personal-'));
  const { freshPackage } = makePackagePair(fixtureRoot);
  const project = createRepository('skillshop-personal-upgrade-project');
  const unrelated = createRepository('skillshop-personal-upgrade-cwd');
  const setup = fixtureEnv(fixtureRoot);
  const globalPackage = path.join(setup.globalRoot, 'skillshop');
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };
  const library = path.join(fixtureRoot, 'personal-library');

  try {
    copyPackage(globalPackage, { packageVersion: '2.1.0', skillVersions: { skillshop: '2026.10.2' } });
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'personal-upgrade-project', version: '1.0.0', devDependencies: { skillshop: '^2.1.0' } }, null, 2));
    invokeOk(globalPackage, project, ['library', 'init', library], env);
    const personalSkill = path.join(library, 'skills', 'skillshop');
    fs.mkdirSync(path.join(personalSkill, 'references'), { recursive: true });
    fs.writeFileSync(path.join(personalSkill, 'SKILL.md'), '---\nname: skillshop\ndescription: User-authored Skillshop guidance.\n---\n\nPersonal source.\n');
    fs.writeFileSync(path.join(personalSkill, 'references', 'local.md'), 'Personal reference.\n');
    invokeOk(globalPackage, project, ['install', 'skillshop'], env);
    invokeOk(globalPackage, project, ['--global', 'install', 'skillshop'], env);

    const projectCopy = path.join(project, '.agents', 'skills', 'skillshop');
    const globalCopy = path.join(setup.home, '.agents', 'skills', 'skillshop');
    for (const copy of [projectCopy, globalCopy]) {
      fs.writeFileSync(path.join(copy, 'SKILL.md'), 'local changes to a personal source must survive package upgrade\n');
      fs.writeFileSync(path.join(copy, 'reference-edit.md'), 'also user managed\n');
    }
    const projectBefore = fs.readFileSync(path.join(projectCopy, 'SKILL.md'));
    const globalBefore = fs.readFileSync(path.join(globalCopy, 'SKILL.md'));
    const projectExtraBefore = fs.readFileSync(path.join(projectCopy, 'reference-edit.md'));
    const globalExtraBefore = fs.readFileSync(path.join(globalCopy, 'reference-edit.md'));

    const result = invoke(globalPackage, unrelated, ['upgrade'], env);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /fresh-runtime-only-marker/);
    assert.deepEqual(fs.readFileSync(path.join(projectCopy, 'SKILL.md')), projectBefore);
    assert.deepEqual(fs.readFileSync(path.join(globalCopy, 'SKILL.md')), globalBefore);
    assert.deepEqual(fs.readFileSync(path.join(projectCopy, 'reference-edit.md')), projectExtraBefore);
    assert.deepEqual(fs.readFileSync(path.join(globalCopy, 'reference-edit.md')), globalExtraBefore);
    assert.equal(fs.readFileSync(path.join(personalSkill, 'SKILL.md'), 'utf8').includes('Personal source.'), true);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
    fs.rmSync(unrelated, { recursive: true, force: true });
  }
});

test('source-checkout upgrade keeps compatibility behavior and does not edit checkout or ambient project manifests', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-checkout-'));
  const { freshPackage } = makePackagePair(fixtureRoot);
  const project = createRepository('skillshop-checkout-consumer');
  const setup = fixtureEnv(fixtureRoot);
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };
  const checkoutManifestPath = path.join(repositoryRoot, 'package.json');
  const checkoutManifestBefore = fs.readFileSync(checkoutManifestPath);

  try {
    const projectManifestPath = path.join(project, 'package.json');
    fs.writeFileSync(projectManifestPath, JSON.stringify({ name: 'ambient-consumer', dependencies: { 'other-tool': '^4.0.0' } }, null, 2));
    const projectManifestBefore = fs.readFileSync(projectManifestPath);
    const result = invoke(repositoryRoot, project, ['upgrade'], env);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /fresh-runtime-only-marker/);
    assert.match(result.stdout, /global installation \(source-checkout compatibility mode\)/);
    assert.deepEqual(fs.readFileSync(projectManifestPath), projectManifestBefore);
    assert.deepEqual(fs.readFileSync(checkoutManifestPath), checkoutManifestBefore);
    const installCall = fs.readFileSync(setup.npmLog, 'utf8').trim().split('\n').map(JSON.parse).find(({ args }) => args[0] === 'install');
    assert.deepEqual(installCall.args, ['install', '--global', 'skillshop@latest']);
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('npm install failure leaves stale managed copies untouched and skips fresh continuation', (t) => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-failure-'));
  const { freshPackage } = makePackagePair(fixtureRoot);
  const project = createRepository('skillshop-install-failure');
  const setup = fixtureEnv(fixtureRoot, { env: { FAKE_NPM_FAIL: '1' } });
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };

  try {
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'failure-project', devDependencies: { skillshop: '^2.1.0' } }, null, 2));
    const oldPackage = path.join(project, 'node_modules', 'skillshop');
    copyPackage(oldPackage, { packageVersion: '2.1.0', skillVersions: { skillshop: '2026.10.2', changelog: '2026.8.29' } });
    invokeOk(oldPackage, project, ['changelog'], env);
    const skillPath = path.join(project, '.agents', 'skills', 'changelog');
    const manifestPath = path.join(skillPath, 'SKILL.md');
    fs.writeFileSync(manifestPath, 'stale and locally customized; npm failure must not reconcile this\n');
    const contentsBefore = fs.readFileSync(manifestPath);
    const lockBefore = fs.readFileSync(projectManifest(project));
    const result = invoke(oldPackage, project, ['upgrade'], env);

    assert.equal(result.status, 1);
    assert.match(result.stderr, /npm upgrade failed .*managed copies were not refreshed/);
    assert.deepEqual(fs.readFileSync(manifestPath), contentsBefore);
    assert.deepEqual(fs.readFileSync(projectManifest(project)), lockBefore);
    assert.equal(JSON.parse(fs.readFileSync(setup.npmLog, 'utf8').trim()).args[0], 'install');
    assert.equal(readJson(path.join(project, 'package.json')).devDependencies.skillshop, '^2.1.0');
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test('local npm upgrade selects an explicit save flag for its existing dependency section', () => {
  const sections = [
    ['dependencies', 'prod'],
    ['devDependencies', 'dev'],
    ['optionalDependencies', 'optional'],
    ['peerDependencies', 'peer']
  ];
  for (const [section, saveFlag] of sections) {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), `skillshop-upgrade-${section}-`));
    const { freshPackage } = makePackagePair(fixtureRoot);
    const project = path.join(fixtureRoot, 'consumer');
    fs.mkdirSync(project);
    const setup = fixtureEnv(fixtureRoot);
    const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };
    const packageJson = { name: 'section-consumer', version: '1.0.0', [section]: { skillshop: '^2.1.0', 'other-tool': '^4.0.0' } };

    try {
      fs.writeFileSync(path.join(project, 'package.json'), `${JSON.stringify(packageJson, null, 2)}\n`);
      const oldPackage = path.join(project, 'node_modules', 'skillshop');
      copyPackage(oldPackage, { packageVersion: '2.1.0' });
      const result = invoke(oldPackage, project, ['upgrade'], env);
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
      assert.match(result.stdout, /fresh-runtime-only-marker/);
      const updatedPackage = readJson(path.join(project, 'package.json'));
      assert.equal(updatedPackage[section].skillshop, '^2.1.1');
      assert.equal(updatedPackage[section]['other-tool'], '^4.0.0');
      for (const otherSection of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
        if (otherSection !== section) assert.equal(updatedPackage[otherSection], undefined);
      }
      const calls = fs.readFileSync(setup.npmLog, 'utf8').trim().split('\n').map(JSON.parse);
      assert.deepEqual(calls[0].args, ['install', `--save-${saveFlag}`, 'skillshop@latest']);
    } finally {
      fs.rmSync(fixtureRoot, { recursive: true, force: true });
    }
  }
});

test('successful npm install reports fresh CLI continuation failures without refreshing copies', () => {
  for (const continuationFailure of ['missing CLI', 'failed CLI']) {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-continuation-'));
    const { freshPackage } = makePackagePair(fixtureRoot);
    const project = createRepository('skillshop-continuation-failure');
    const setup = fixtureEnv(fixtureRoot, {
      env: continuationFailure === 'missing CLI'
        ? { FAKE_OMIT_FRESH_CLI: '1' }
        : { FAKE_FRESH_CLI_FAIL: '1' }
    });
    const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };

    try {
      fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'continuation-project', devDependencies: { skillshop: '^2.1.0' } }, null, 2));
      const oldPackage = path.join(project, 'node_modules', 'skillshop');
      copyPackage(oldPackage, { packageVersion: '2.1.0', skillVersions: { changelog: '2026.8.29' } });
      invokeOk(oldPackage, project, ['changelog'], env);
      const manifestPath = path.join(project, '.agents', 'skills', 'changelog', 'SKILL.md');
      fs.writeFileSync(manifestPath, 'stale body that continuation must not reconcile\n');
      const manifestBefore = fs.readFileSync(manifestPath);
      const result = invoke(oldPackage, project, ['upgrade'], env);

      assert.equal(result.status, 1);
      assert.match(result.stderr, /npm upgrade succeeded, but/);
      assert.deepEqual(fs.readFileSync(manifestPath), manifestBefore);
      assert.equal(readJson(path.join(project, 'package.json')).devDependencies.skillshop, '^2.1.1');
      if (continuationFailure === 'missing CLI') {
        assert.match(result.stderr, /newly installed Skillshop CLI could not be found/);
      } else {
        assert.match(result.stderr, /fresh Skillshop managed-copy refresh failed with exit 37/);
      }
    } finally {
      fs.rmSync(fixtureRoot, { recursive: true, force: true });
      fs.rmSync(project, { recursive: true, force: true });
    }
  }
});

test('fresh-runtime partial-copy failure reports completed work and leaves unsafe targets untouched', (t) => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-upgrade-partial-'));
  const { freshPackage } = makePackagePair(fixtureRoot);
  const project = createRepository('skillshop-partial-refresh');
  const setup = fixtureEnv(fixtureRoot);
  const env = { ...setup.env, FAKE_UPGRADE_PACKAGE: freshPackage };

  try {
    fs.writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'partial-project', dependencies: { skillshop: '^2.1.0' } }, null, 2));
    const oldPackage = path.join(project, 'node_modules', 'skillshop');
    copyPackage(oldPackage, { packageVersion: '2.1.0', skillVersions: { skillshop: '2026.10.2', changelog: '2026.8.29' } });
    invokeOk(oldPackage, project, ['changelog'], env);
    const lockPath = projectManifest(project);
    const lock = readJson(lockPath);
    const skillshopTarget = path.join(project, '.agents', 'skills', 'skillshop');
    const external = path.join(fixtureRoot, 'external-skillshop');
    fs.cpSync(skillshopTarget, external, { recursive: true });
    fs.rmSync(skillshopTarget, { recursive: true, force: true });
    fs.symlinkSync(external, skillshopTarget, 'dir');
    const externalBefore = fs.readFileSync(path.join(external, 'SKILL.md'));
    const changelogPath = path.join(project, '.agents', 'skills', 'changelog');

    const result = invoke(oldPackage, project, ['upgrade'], env);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Managed-copy refresh summary: 1 updated/);
    assert.match(result.stderr, /npm upgrade succeeded, but fresh Skillshop managed-copy refresh failed/);
    assert.match(result.stderr, /skillshop: upgrade refresh: skillshop:/);
    assert.equal(versionOf(changelogPath), '2026.8.30');
    assert.equal(fs.lstatSync(skillshopTarget).isSymbolicLink(), true);
    assert.deepEqual(fs.readFileSync(path.join(external, 'SKILL.md')), externalBefore);
    assert.equal(lock.skills.skillshop.version, '2026.10.2');
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
});
