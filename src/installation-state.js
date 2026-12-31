import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const installationManifestName = '.skillshop-lock';
const skillNamePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;

export function assertRegularPath(target) {
  const absolute = path.resolve(target);
  let current = path.parse(absolute).root;
  for (const segment of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      // macOS exposes its system temporary directories through these aliases.
      const systemAlias = process.platform === 'darwin' && ['/var', '/tmp'].includes(current);
      if (fs.lstatSync(current).isSymbolicLink() && !systemAlias) throw new Error(`installation path contains a symlink: ${current}`);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

export function atomicJson(file, value) {
  assertRegularPath(file);
  const contents = `${JSON.stringify(value, null, 2)}\n`;
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === contents) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp-${randomUUID()}`;
  try {
    fs.writeFileSync(temporary, contents, { flag: 'wx' });
    fs.renameSync(temporary, file);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export function sameOwner(left, right) {
  return left?.kind === right?.kind && left?.id === right?.id;
}

export function readInstallationManifest(directory) {
  const file = path.join(directory, installationManifestName);
  assertRegularPath(file);
  if (!fs.existsSync(file)) return { manifestVersion: 1, skills: {} };
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`cannot parse ${file}: ${error.message}`); }
  if (manifest?.manifestVersion !== 1 || !manifest.skills || typeof manifest.skills !== 'object' || Array.isArray(manifest.skills)) {
    throw new Error(`${file} is not a supported Skillshop installation manifest`);
  }
  for (const [name, entry] of Object.entries(manifest.skills)) {
    if (!skillNamePattern.test(name) || !entry || typeof entry !== 'object' ||
        typeof entry.owner?.kind !== 'string' || !entry.owner.kind || typeof entry.owner?.id !== 'string' || !entry.owner.id) {
      throw new Error(`${file} has an invalid ownership entry for ${name}`);
    }
  }
  return manifest;
}

export function writeInstallationManifest(directory, manifest) {
  atomicJson(path.join(directory, installationManifestName), {
    manifestVersion: 1,
    skills: Object.fromEntries(Object.entries(manifest.skills).sort(([a], [b]) => a.localeCompare(b)))
  });
}

export function assertInstallationOwner(directory, name, owner, { requireOwned = false } = {}) {
  if (!skillNamePattern.test(name)) throw new Error(`invalid skill name: ${name}`);
  const target = path.join(directory, name);
  assertRegularPath(target);
  const manifest = readInstallationManifest(directory);
  const existing = manifest.skills[name];
  if (existing && !sameOwner(existing.owner, owner)) {
    throw new Error(`${target} is owned by ${existing.owner.kind}:${existing.owner.id}; refusing to replace or remove it`);
  }
  if (!existing && (requireOwned || fs.existsSync(target))) {
    throw new Error(`${target} exists or was requested for removal but is not a Skillshop-managed copy owned by ${owner.kind}:${owner.id}`);
  }
  return manifest;
}

export function stateHome() {
  if (process.env.SKILLSHOP_HOME) return process.env.SKILLSHOP_HOME;
  if (process.env.SKILLZ_HOME) return process.env.SKILLZ_HOME;
  const current = path.join(os.homedir(), '.skillshop');
  const legacy = path.join(os.homedir(), '.skillz');
  return fs.existsSync(current) || !fs.existsSync(legacy) ? current : legacy;
}

export function readInstallationIndex(home = stateHome()) {
  const file = path.join(home, 'installations.json');
  assertRegularPath(file);
  if (!fs.existsSync(file)) return [];
  let index;
  try { index = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new Error(`cannot parse ${file}: ${error.message}`); }
  if (index?.indexVersion !== 1 || !Array.isArray(index.installations) || index.installations.some((entry) =>
    !entry || !path.isAbsolute(entry.directory ?? '') || !['project', 'global'].includes(entry.scope) ||
    (entry.scope === 'project' && !path.isAbsolute(entry.root ?? '')))) {
    throw new Error(`${file} is not a supported installation discovery index`);
  }
  return index.installations;
}

export function registerInstallationDirectory(directory, { root = null, home = stateHome() } = {}) {
  const entry = root ? { directory: path.resolve(directory), scope: 'project', root: path.resolve(root) }
    : { directory: path.resolve(directory), scope: 'global' };
  const entries = readInstallationIndex(home).filter((item) => item.directory !== entry.directory);
  entries.push(entry);
  entries.sort((a, b) => a.directory.localeCompare(b.directory));
  atomicJson(path.join(home, 'installations.json'), { indexVersion: 1, installations: entries });
}
