#!/usr/bin/env node

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const lockFileName = '.skillz-lock';

class CliError extends Error {}

function unquote(value) {
  const trimmed = value.trim();
  const match = trimmed.match(/^(['"])(.*)\1$/);
  return match ? match[2] : trimmed;
}

function validateSkillName(name) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) {
    throw new CliError(`invalid skill name: ${name}`);
  }
}

function skillMetadata(name) {
  validateSkillName(name);
  const sourceDir = path.join(packageRoot, name);
  const manifestPath = path.join(sourceDir, 'SKILL.md');

  if (!fs.existsSync(manifestPath)) {
    throw new CliError(`unknown skill: ${name}`);
  }

  const lines = fs.readFileSync(manifestPath, 'utf8').split(/\r?\n/);
  if (lines[0] !== '---') {
    throw new CliError(`${name}/SKILL.md has no front matter`);
  }

  const frontMatterEnd = lines.indexOf('---', 1);
  const frontMatter = lines.slice(1, frontMatterEnd === -1 ? lines.length : frontMatterEnd);
  const metadataStart = frontMatter.findIndex((line) => /^metadata:\s*$/.test(line));
  let author;
  let version;

  if (metadataStart !== -1) {
    for (const line of frontMatter.slice(metadataStart + 1)) {
      if (line !== '' && !/^\s+/.test(line)) break;
      const authorMatch = line.match(/^\s+author:\s*(.+)$/);
      const versionMatch = line.match(/^\s+version:\s*(.+)$/);
      if (authorMatch) author = unquote(authorMatch[1]);
      if (versionMatch) version = unquote(versionMatch[1]);
    }
  }

  if (!author || !version) {
    throw new CliError(`${name}/SKILL.md must declare metadata.author and metadata.version`);
  }

  return { name, author, version, sourceDir };
}

function availableSkills() {
  return fs.readdirSync(packageRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(packageRoot, name, 'SKILL.md')))
    .sort();
}

function printHelp() {
  console.log(`Usage:
  skillz <name> [--version <version>] [--global]
  skillz install <name> [--version <version>] [--global]
  skillz uninstall <name> [--global]
  skillz update [name]
  skillz list

Install, uninstall, and update skills from the local registry.

Options:
  -g, --global             Use ~/.agents/skills without a lockfile
  -v, --version <version>  Require an exact skill version
  -h, --help               Show this help

Conveniences:
  skillz i <name>          Alias for install
  skillz add <name>        Alias for install
  skillz rm <name>         Alias for uninstall
  skillz <name>@<version>  Install an exact version

Available skills:
  ${availableSkills().join('\n  ')}`);
}

function projectRoot(startDir) {
  let current = path.resolve(startDir);

  while (true) {
    if (fs.existsSync(path.join(current, '.git'))) return current;

    const parent = path.dirname(current);
    if (parent === current) return path.resolve(startDir);
    current = parent;
  }
}

function directoriesToRoot(startDir, rootDir) {
  const directories = [];
  let current = path.resolve(startDir);

  while (true) {
    directories.push(current);
    if (current === rootDir) return directories;

    const parent = path.dirname(current);
    if (parent === current) return [rootDir];
    current = parent;
  }
}

function findLockRoot(cwd) {
  const root = projectRoot(cwd);
  return directoriesToRoot(cwd, root)
    .find((directory) => fs.existsSync(path.join(directory, lockFileName))) ?? null;
}

function resolveAgentDir(cwd) {
  const root = projectRoot(cwd);
  const directories = directoriesToRoot(cwd, root);

  for (const agentDirName of ['.agents', '.github', '.codex']) {
    for (const directory of directories) {
      const candidate = path.join(directory, agentDirName);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        return candidate;
      }
    }
  }

  return path.join(root, '.agents');
}

function emptyLock() {
  return { lockfileVersion: 1, registry: 'local', skills: {} };
}

function readLock(root) {
  const lockPath = path.join(root, lockFileName);
  if (!fs.existsSync(lockPath)) return emptyLock();

  let lock;
  try {
    lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  } catch (error) {
    throw new CliError(`cannot parse ${lockPath}: ${error.message}`);
  }

  if (lock?.lockfileVersion !== 1 || lock.registry !== 'local' || !lock.skills || Array.isArray(lock.skills)) {
    throw new CliError(`${lockPath} is not a supported skillz lockfile`);
  }

  return lock;
}

function relativePath(root, target) {
  return path.relative(root, target).split(path.sep).join('/');
}

function lockedTarget(root, name, entry) {
  if (!entry || typeof entry.path !== 'string') {
    throw new CliError(`lock entry for ${name} has no install path`);
  }

  const target = path.resolve(root, entry.path);
  const relative = path.relative(root, target);
  if (relative === '' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new CliError(`lock entry for ${name} points outside the project`);
  }
  if (path.basename(target) !== name || path.basename(path.dirname(target)) !== 'skills') {
    throw new CliError(`lock entry for ${name} is not a skills/${name} directory`);
  }

  return target;
}

function inferredAgentDir(root, lock, cwd) {
  const preferredName = lock.skills.skillz ? 'skillz' : Object.keys(lock.skills).sort()[0];
  if (!preferredName) return resolveAgentDir(cwd);
  return path.dirname(path.dirname(lockedTarget(root, preferredName, lock.skills[preferredName])));
}

function writeLock(root, lock) {
  const skills = Object.fromEntries(
    Object.entries(lock.skills).sort(([left], [right]) => left.localeCompare(right))
  );
  const stableLock = { lockfileVersion: 1, registry: 'local', skills };
  const lockPath = path.join(root, lockFileName);
  const temporaryPath = `${lockPath}.tmp-${process.pid}`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(stableLock, null, 2)}\n`);
  fs.renameSync(temporaryPath, lockPath);
}

function replaceSkillDirectory(sourceDir, targetDir) {
  const temporaryDir = `${targetDir}.skillz-tmp-${process.pid}`;
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.rmSync(temporaryDir, { recursive: true, force: true });
  fs.cpSync(sourceDir, temporaryDir, { recursive: true, force: true });
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.renameSync(temporaryDir, targetDir);
}

function installAt(name, requestedVersion, targetDir) {
  const metadata = skillMetadata(name);
  if (requestedVersion && requestedVersion !== metadata.version) {
    throw new CliError(
      `${name}@${requestedVersion} is unavailable; local registry provides ${name}@${metadata.version}`
    );
  }

  const updating = fs.existsSync(targetDir);
  replaceSkillDirectory(metadata.sourceDir, targetDir);
  return { ...metadata, targetDir, updating };
}

function lockEntry(root, result) {
  return {
    version: result.version,
    author: result.author,
    path: relativePath(root, result.targetDir)
  };
}

function installGlobal(name, requestedVersion) {
  const targetDir = path.join(os.homedir(), '.agents', 'skills', name);
  const result = installAt(name, requestedVersion, targetDir);
  console.log(`${result.updating ? 'Updated' : 'Installed'} ${name}@${result.version} at ${targetDir}`);
}

function installLocal(name, requestedVersion, cwd) {
  const root = findLockRoot(cwd) ?? projectRoot(cwd);
  const lock = readLock(root);
  const agentDir = inferredAgentDir(root, lock, cwd);
  const names = [...new Set([...Object.keys(lock.skills), name, 'skillz'])].sort();
  const installs = names.map((skillName) => {
    const metadata = skillMetadata(skillName);
    const targetDir = lock.skills[skillName]
      ? lockedTarget(root, skillName, lock.skills[skillName])
      : path.join(agentDir, 'skills', skillName);
    return { metadata, targetDir };
  });
  const requestedMetadata = installs.find(({ metadata }) => metadata.name === name).metadata;
  if (requestedVersion && requestedVersion !== requestedMetadata.version) {
    throw new CliError(
      `${name}@${requestedVersion} is unavailable; local registry provides ${name}@${requestedMetadata.version}`
    );
  }

  for (const { metadata, targetDir } of installs) {
    const version = metadata.name === name ? requestedVersion : null;
    const result = installAt(metadata.name, version, targetDir);
    lock.skills[result.name] = lockEntry(root, result);
    console.log(
      `${result.updating ? 'Updated' : 'Installed'} ${result.name}@${result.version} at ${result.targetDir}`
    );
  }

  writeLock(root, lock);
  console.log(`Wrote ${path.join(root, lockFileName)}`);
}

function uninstallGlobal(name) {
  const targetDir = path.join(os.homedir(), '.agents', 'skills', name);
  if (!fs.existsSync(targetDir)) {
    throw new CliError(`${name} is not installed globally at ${targetDir}`);
  }

  fs.rmSync(targetDir, { recursive: true });
  console.log(`Uninstalled ${name} from ${targetDir}`);
}

function uninstallLocal(name, cwd) {
  const root = findLockRoot(cwd);
  if (!root) throw new CliError(`no ${lockFileName} found in this project`);

  const lock = readLock(root);
  if (!lock.skills[name]) {
    throw new CliError(`${name} is not listed in ${path.join(root, lockFileName)}`);
  }

  const targetDir = lockedTarget(root, name, lock.skills[name]);
  fs.rmSync(targetDir, { recursive: true, force: true });
  delete lock.skills[name];
  writeLock(root, lock);

  console.log(`Uninstalled ${name} from ${targetDir}`);
  console.log(`Updated ${path.join(root, lockFileName)}`);
}

function updateLocal(requestedName, cwd) {
  const root = findLockRoot(cwd);
  if (!root) throw new CliError(`no ${lockFileName} found in this project`);

  const lock = readLock(root);
  if (requestedName && !lock.skills[requestedName]) {
    throw new CliError(`${requestedName} is not listed in ${path.join(root, lockFileName)}`);
  }

  const names = requestedName ? [requestedName] : Object.keys(lock.skills);
  const agentDir = inferredAgentDir(root, lock, cwd);

  const updates = [...new Set(names)].sort().map((name) => {
    const metadata = skillMetadata(name);
    const targetDir = lock.skills[name]
      ? lockedTarget(root, name, lock.skills[name])
      : path.join(agentDir, 'skills', name);
    return { metadata, targetDir };
  });

  for (const { metadata, targetDir } of updates) {
    const result = installAt(metadata.name, null, targetDir);
    lock.skills[result.name] = lockEntry(root, result);
    console.log(`Updated ${result.name}@${result.version} at ${targetDir}`);
  }

  writeLock(root, lock);
  console.log(`Updated ${path.join(root, lockFileName)}`);
}

function parseSkillSpec(spec, requestedVersion) {
  const separator = spec.lastIndexOf('@');
  if (separator <= 0) return { name: spec, version: requestedVersion };

  const name = spec.slice(0, separator);
  const inlineVersion = spec.slice(separator + 1);
  if (!inlineVersion) throw new CliError(`missing version in ${spec}`);
  if (requestedVersion && requestedVersion !== inlineVersion) {
    throw new CliError(`conflicting versions requested for ${name}`);
  }
  return { name, version: inlineVersion };
}

function parseArgs(argv) {
  const positional = [];
  let globalInstall = false;
  let requestedVersion = null;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--global' || argument === '-g') {
      globalInstall = true;
    } else if (argument === '--version' || argument === '-v') {
      requestedVersion = argv[index + 1];
      if (!requestedVersion) throw new CliError(`${argument} requires a version`);
      index += 1;
    } else if (argument.startsWith('--version=')) {
      requestedVersion = argument.slice('--version='.length);
      if (!requestedVersion) throw new CliError('--version requires a version');
    } else if (argument.startsWith('-')) {
      throw new CliError(`unknown option: ${argument}`);
    } else {
      positional.push(argument);
    }
  }

  return { positional, globalInstall, requestedVersion };
}

function listSkills() {
  for (const name of availableSkills()) {
    const metadata = skillMetadata(name);
    console.log(`${name}@${metadata.version} — ${metadata.author}`);
  }
}

function main(argv) {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    printHelp();
    return;
  }
  if (argv.length === 1 && (argv[0] === '--version' || argv[0] === '-v')) {
    console.log(packageJson.version);
    return;
  }

  const { positional, globalInstall, requestedVersion } = parseArgs(argv);
  const command = positional[0];

  if (command === 'list' || command === 'ls') {
    if (positional.length !== 1 || requestedVersion || globalInstall) {
      throw new CliError('list does not accept skill or install options');
    }
    listSkills();
    return;
  }

  if (command === 'update' || command === 'up') {
    if (globalInstall) throw new CliError('global updates are not tracked; reinstall the global skill by name');
    if (requestedVersion) throw new CliError('update uses the current registry versions and does not accept --version');
    if (positional.length > 2) throw new CliError('update accepts at most one locked skill name');
    updateLocal(positional[1] ?? null, process.cwd());
    return;
  }

  const uninstallAliases = new Set(['uninstall', 'remove', 'rm']);
  if (uninstallAliases.has(command)) {
    if (requestedVersion) throw new CliError('uninstall does not accept --version');
    if (positional.length !== 2) throw new CliError('uninstall expects exactly one skill name');

    const name = positional[1];
    validateSkillName(name);
    if (globalInstall) uninstallGlobal(name);
    else uninstallLocal(name, process.cwd());
    return;
  }

  const installAliases = new Set(['install', 'i', 'add']);
  const spec = installAliases.has(command) ? positional[1] : command;
  const expectedLength = installAliases.has(command) ? 2 : 1;
  if (!spec || positional.length !== expectedLength) {
    throw new CliError('expected exactly one skill name');
  }

  const { name, version } = parseSkillSpec(spec, requestedVersion);
  validateSkillName(name);
  if (globalInstall) installGlobal(name, version);
  else installLocal(name, version, process.cwd());
}

try {
  main(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof CliError)) throw error;
  console.error(`skillz: ${error.message}`);
  process.exitCode = 1;
}
