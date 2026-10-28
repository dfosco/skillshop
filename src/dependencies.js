import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fetchGitHubSkill, parseGitHubSkillReference } from './github-library.js';
import { atomicJson, assertRegularPath, assertInstallationOwner, readInstallationManifest, writeInstallationManifest, sameOwner } from './installation-state.js';

export const dependencyManifestName = 'skillshop.json';
export const dependencyLockName = 'skillshop-lock.json';
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const sorted = (value) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));

export function parseDependencyReference(value) {
  if (typeof value !== 'string') throw new Error('skill dependency must be @owner/skill or @owner/skill@ref');
  const separator = value.lastIndexOf('@');
  const reference = separator > 0 ? value.slice(0, separator) : value;
  const ref = separator > 0 ? value.slice(separator + 1) : null;
  if (ref !== null && (!ref || ref.startsWith('-') || !/^[A-Za-z0-9_./-]+$/.test(ref) || ref.includes('..') || ref.endsWith('/'))) {
    throw new Error(`invalid skill dependency ref: ${ref}`);
  }
  return { ...parseGitHubSkillReference(reference), reference, ref, requested: value };
}

export function dependencyProjectRoot(cwd = process.cwd()) {
  let current = path.resolve(cwd);
  while (true) {
    if (fs.existsSync(path.join(current, dependencyManifestName)) || fs.existsSync(path.join(current, '.git'))) return fs.realpathSync(current);
    const parent = path.dirname(current);
    if (parent === current) return fs.realpathSync(cwd);
    current = parent;
  }
}

function readJson(file) {
  assertRegularPath(file);
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`cannot parse ${file}: ${error.message}`); }
}

function skillsPath(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\')) throw new Error('dependency skillsDirectory must be a relative project directory');
  const directory = path.resolve(root, relative);
  const contained = path.relative(root, directory);
  if (!contained || contained === '..' || contained.startsWith(`..${path.sep}`) || path.isAbsolute(contained)) throw new Error('dependency skillsDirectory escapes the project');
  assertRegularPath(directory);
  return directory;
}

function readManifest(root, { create = false } = {}) {
  const manifest = readJson(path.join(root, dependencyManifestName));
  if (!manifest) {
    if (create) return { schemaVersion: 1, skillsDirectory: '.agents/skills', dependencies: {} };
    throw new Error(`no ${dependencyManifestName}; add a dependency with skillshop dependency add @owner/skill@ref`);
  }
  if (manifest.schemaVersion !== 1 || !object(manifest.dependencies)) throw new Error(`${dependencyManifestName} is not a supported dependency manifest`);
  skillsPath(root, manifest.skillsDirectory);
  for (const [name, reference] of Object.entries(manifest.dependencies)) {
    if (parseDependencyReference(reference).name !== name) throw new Error(`dependency ${name} must match its upstream skill name`);
  }
  return manifest;
}

function readLock(root) {
  const lock = readJson(path.join(root, dependencyLockName));
  if (!lock) return null;
  if (lock.lockfileVersion !== 1 || !object(lock.dependencies)) throw new Error(`${dependencyLockName} is not a supported dependency lockfile`);
  skillsPath(root, lock.skillsDirectory);
  for (const [name, entry] of Object.entries(lock.dependencies)) {
    if (!object(entry)) throw new Error(`invalid locked dependency ${name}`);
    const parsed = parseDependencyReference(entry.reference);
    if (parsed.name !== name || entry.repository !== parsed.repository || !/^[a-f0-9]{40,64}$/.test(entry.commit) || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(entry.integrity)) {
      throw new Error(`invalid locked dependency ${name}`);
    }
  }
  return lock;
}

export function skillIntegrity(directory) {
  assertRegularPath(directory);
  const hash = createHash('sha256');
  const visit = (relative = '') => {
    const absolute = path.join(directory, relative);
    const stat = fs.lstatSync(absolute);
    if (stat.isSymbolicLink()) throw new Error(`skill contains a symlink: ${absolute}`);
    if (stat.isDirectory()) {
      hash.update(JSON.stringify(['directory', relative]));
      for (const name of fs.readdirSync(absolute).sort()) visit(relative ? `${relative}/${name}` : name);
    } else if (stat.isFile()) {
      const contents = fs.readFileSync(absolute);
      hash.update(JSON.stringify(['file', relative, Boolean(stat.mode & 0o111), contents.length]));
      hash.update(contents);
    } else throw new Error(`skill contains a non-regular entry: ${absolute}`);
  };
  visit();
  return `sha256-${hash.digest('base64')}`;
}

function lockMatches(manifest, lock) {
  return lock && lock.skillsDirectory === manifest.skillsDirectory &&
    JSON.stringify(sorted(manifest.dependencies)) === JSON.stringify(sorted(Object.fromEntries(Object.entries(lock.dependencies).map(([name, entry]) => [name, entry.reference]))));
}

function snapshotFile(file) {
  assertRegularPath(file);
  return fs.existsSync(file) ? { bytes: fs.readFileSync(file), mode: fs.statSync(file).mode & 0o777 } : null;
}

function dependencyExclusion(root, manifest, directories) {
  let gitRoot;
  try { gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
  const relativeRoot = path.relative(gitRoot, root);
  if (relativeRoot === '..' || relativeRoot.startsWith(`..${path.sep}`) || path.isAbsolute(relativeRoot)) throw new Error('dependency project is outside its Git root');
  const gitPath = execFileSync('git', ['rev-parse', '--git-path', 'info/exclude'], { cwd: root, encoding: 'utf8' }).trim();
  const file = path.resolve(root, gitPath);
  assertRegularPath(file);
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const begin = '# >>> skillshop project dependencies >>>';
  const end = '# <<< skillshop project dependencies <<<';
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const starts = lines.flatMap((line, i) => line === begin ? [i] : []);
  const ends = lines.flatMap((line, i) => line === end ? [i] : []);
  if (starts.length !== ends.length || starts.length > 1 || (starts.length && starts[0] >= ends[0])) throw new Error('dependency Git exclude markers are malformed');
  const retained = starts.length ? [...lines.slice(0, starts[0]), ...lines.slice(ends[0] + 1)] : lines;
  while (retained.at(-1) === '') retained.pop();
  const pattern = (target) => `/${path.relative(gitRoot, target).split(path.sep).join('/').replaceAll('\\', '\\\\').replace(/([ !#*?\[\]])/g, '\\$1')}`;
  const directory = skillsPath(root, manifest.skillsDirectory);
  const paths = [...directories.keys()].map((installedDirectory) => pattern(path.join(installedDirectory, '.skillshop-lock')));
  paths.push(...Object.keys(manifest.dependencies).map((name) => `${pattern(path.join(directory, name))}/`));
  return { file, contents: `${[...retained, ...(retained.length ? [''] : []), begin, ...[...new Set(paths)].sort(), end].join('\n')}\n` };
}

// All downloads and ownership/integrity checks finish before mutating any
// installation. Backups keep replacement/removal and metadata writes recoverable.
function commitChanges(root, manifest, lock, changes, directoryStates, { saveManifest }) {
  const token = randomUUID();
  const exclusion = dependencyExclusion(root, manifest, directoryStates);
  const files = [path.join(root, dependencyLockName), ...(saveManifest ? [path.join(root, dependencyManifestName)] : []),
    ...[...directoryStates.keys()].map((directory) => path.join(directory, '.skillshop-lock')), ...(exclusion ? [exclusion.file] : [])];
  const before = new Map(files.map((file) => [file, snapshotFile(file)]));
  const applied = [];
  try {
    for (const change of changes) {
      const target = path.join(change.directory, change.name);
      const backup = `${target}.skillshop-backup-${token}`;
      const temporary = `${target}.skillshop-tmp-${token}`;
      fs.mkdirSync(change.directory, { recursive: true });
      if (change.source) fs.cpSync(change.source, temporary, { recursive: true });
      const existed = fs.existsSync(target);
      if (existed) fs.renameSync(target, backup);
      const step = { target, backup, temporary, existed };
      applied.push(step);
      if (change.source) fs.renameSync(temporary, target);
    }
    for (const [directory, state] of directoryStates) writeInstallationManifest(directory, state);
    atomicJson(path.join(root, dependencyLockName), lock);
    if (saveManifest) atomicJson(path.join(root, dependencyManifestName), { ...manifest, dependencies: sorted(manifest.dependencies) });
    if (exclusion && (!before.get(exclusion.file) || before.get(exclusion.file).bytes.toString('utf8') !== exclusion.contents)) {
      fs.mkdirSync(path.dirname(exclusion.file), { recursive: true });
      fs.writeFileSync(exclusion.file, exclusion.contents);
    }
  } catch (error) {
    for (const step of applied.reverse()) {
      fs.rmSync(step.target, { recursive: true, force: true });
      if (step.existed) fs.renameSync(step.backup, step.target);
    }
    for (const [file, previous] of before) {
      if (previous) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, previous.bytes, { mode: previous.mode });
        fs.chmodSync(file, previous.mode);
      } else fs.rmSync(file, { force: true });
    }
    throw error;
  } finally {
    for (const change of changes) {
      const target = path.join(change.directory, change.name);
      fs.rmSync(`${target}.skillshop-tmp-${token}`, { recursive: true, force: true });
    }
  }
  // Cleanup after the commit cannot roll back a successfully published install.
  for (const step of applied) fs.rmSync(step.backup, { recursive: true, force: true });
}

function installManifest(root, manifest, previousLock, { frozen = false, saveManifest = false } = {}) {
  if (frozen && !lockMatches(manifest, previousLock)) throw new Error(`${dependencyLockName} is missing or out of date with ${dependencyManifestName}; frozen install refused`);
  const directory = skillsPath(root, manifest.skillsDirectory);
  const owner = { kind: 'dependency', id: 'project' };
  const directories = new Map([[directory, readInstallationManifest(directory)]]);
  if (previousLock) {
    const previousDirectory = skillsPath(root, previousLock.skillsDirectory);
    if (!directories.has(previousDirectory)) directories.set(previousDirectory, readInstallationManifest(previousDirectory));
  }
  // Detect ownership conflicts before network requests, including removals.
  for (const name of Object.keys(manifest.dependencies)) assertInstallationOwner(directory, name, owner);
  const removals = [];
  for (const [installedDirectory, state] of directories) {
    for (const [name, entry] of Object.entries(state.skills)) {
      if (sameOwner(entry.owner, owner) && (installedDirectory !== directory || !Object.hasOwn(manifest.dependencies, name))) {
        assertInstallationOwner(installedDirectory, name, owner, { requireOwned: true });
        removals.push({ directory: installedDirectory, name });
        delete state.skills[name];
      }
    }
  }
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-dependencies-'));
  try {
    const dependencies = {};
    const changes = [...removals];
    for (const [name, reference] of Object.entries(sorted(manifest.dependencies))) {
      const parsed = parseDependencyReference(reference);
      const previous = previousLock?.dependencies[name];
      const locked = previous?.reference === reference ? previous : null;
      const target = path.join(directory, name);
      const existing = directories.get(directory).skills[name];
      let current = false;
      if (locked && existing?.source?.commit === locked.commit && existing?.source?.integrity === locked.integrity && fs.existsSync(target)) {
        current = skillIntegrity(target) === locked.integrity;
      }
      let resolved = locked;
      if (!current) {
        const staging = path.join(temporaryRoot, name);
        fs.mkdirSync(staging);
        const fetched = fetchGitHubSkill(parsed.reference, staging, locked ? { commit: locked.commit } : { ref: parsed.ref });
        const integrity = skillIntegrity(fetched.skillDirectory);
        if (locked && integrity !== locked.integrity) throw new Error(`integrity mismatch for locked dependency ${name}; installation unchanged`);
        resolved = { reference, repository: parsed.repository, commit: fetched.origin.commit, integrity };
        changes.push({ directory, name, source: fetched.skillDirectory });
      }
      dependencies[name] = resolved;
      directories.get(directory).skills[name] = { owner, source: { kind: 'dependency', ...resolved } };
    }
    const lock = { lockfileVersion: 1, skillsDirectory: manifest.skillsDirectory, dependencies };
    commitChanges(root, manifest, lock, changes, directories, { saveManifest });
    return { root, lock, changed: changes.length };
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

export function addDependency(reference, { cwd = process.cwd() } = {}) {
  const parsed = parseDependencyReference(reference);
  const root = dependencyProjectRoot(cwd);
  const manifest = readManifest(root, { create: true });
  manifest.dependencies[parsed.name] = reference;
  return installManifest(root, manifest, readLock(root), { saveManifest: true });
}

export function installDependencies({ cwd = process.cwd(), frozen = false } = {}) {
  const root = dependencyProjectRoot(cwd);
  return installManifest(root, readManifest(root), readLock(root), { frozen });
}

export function updateDependencies(name = null, { cwd = process.cwd() } = {}) {
  const root = dependencyProjectRoot(cwd);
  const manifest = readManifest(root);
  if (name !== null && !Object.hasOwn(manifest.dependencies, name)) throw new Error(`${name} is not a declared project skill dependency`);
  const lock = readLock(root);
  if (lock) {
    for (const key of Object.keys(manifest.dependencies)) {
      if (name === null || key === name) delete lock.dependencies[key];
    }
  }
  return installManifest(root, manifest, lock);
}

export function removeDependency(name, { cwd = process.cwd() } = {}) {
  const root = dependencyProjectRoot(cwd);
  const manifest = readManifest(root);
  if (!Object.hasOwn(manifest.dependencies, name)) throw new Error(`${name} is not a declared project skill dependency`);
  const lock = readLock(root);
  if (!lockMatches(manifest, lock)) throw new Error(`${dependencyLockName} is missing or out of date; install dependencies before removing one`);
  const directory = skillsPath(root, manifest.skillsDirectory);
  const state = assertInstallationOwner(directory, name, { kind: 'dependency', id: 'project' });
  delete state.skills[name];
  delete manifest.dependencies[name];
  delete lock.dependencies[name];
  commitChanges(root, manifest, lock, [{ directory, name }], new Map([[directory, state]]), { saveManifest: true });
  return { root, lock, changed: 1 };
}
