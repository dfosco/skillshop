import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { normalizeSkillSpecifier, parseSkillSpecifier } from './specifier.js';
import { SKILLSHOP_MANIFEST_FILE, SKILLSHOP_SCHEMA_VERSION } from './library.js';

const manifestFiles = new WeakMap();

async function importManifestFile(file) {
  // Content-based cache keys also invalidate in long-lived consumers when two
  // export changes land within the filesystem timestamp resolution.
  const digest = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const url = `${pathToFileURL(file).href}?skillshop=${digest}`;
  const manifest = (await import(url)).default;
  if (manifest && typeof manifest === 'object') manifestFiles.set(manifest, file);
  return manifest;
}

function validatePublishedManifest(manifest, label) {
  if (!manifest || manifest.schemaVersion !== SKILLSHOP_SCHEMA_VERSION || !manifest.skills || typeof manifest.skills !== 'object') {
    throw new Error(`${label} is not a supported Skillshop library manifest`);
  }
  return manifest;
}

export async function loadSkillLibrary(library, { cwd = process.cwd() } = {}) {
  if (library && typeof library === 'object') return validatePublishedManifest(library, 'library object');
  if (typeof library !== 'string' || !library.trim()) throw new Error('library must be a package name, package directory, or manifest object');
  const value = library.trim();
  const local = path.resolve(cwd, value);
  if (fs.existsSync(local) && fs.statSync(local).isDirectory()) {
    const manifestFile = path.join(local, SKILLSHOP_MANIFEST_FILE);
    if (!fs.existsSync(manifestFile)) throw new Error(`${value} has no ${SKILLSHOP_MANIFEST_FILE}; run skillshop build`);
    return validatePublishedManifest(await importManifestFile(manifestFile), value);
  }

  const requireFromConsumer = createRequire(path.join(path.resolve(cwd), 'package.json'));
  let resolved;
  try {
    resolved = requireFromConsumer.resolve(`${value}/skillshop`);
  } catch (error) {
    throw new Error(`Cannot resolve ${value}/skillshop from ${cwd}: ${error.message}`);
  }
  return validatePublishedManifest(await importManifestFile(resolved), value);
}

async function resolvePublishedSkill(manifest, specifier, cwd, seen) {
  const normalized = normalizeSkillSpecifier(specifier);
  let visited = seen.get(manifest);
  if (visited?.has(normalized)) throw new Error(`Cyclic skill re-export for ${normalized}`);
  if (!visited) {
    visited = new Set();
    seen.set(manifest, visited);
  }
  visited.add(normalized);

  const target = manifest.skills[normalized];
  if (target && typeof target === 'object' && !Array.isArray(target)
      && typeof target.from === 'string' && typeof target.skill === 'string') {
    // Resolve from the declaring package, not the consumer project. Each
    // traversal reloads the upstream content-addressed manifest so revocations
    // and redirects are observed even when the aggregator is unchanged.
    const manifestFile = manifestFiles.get(manifest);
    const upstream = await loadSkillLibrary(target.from, {
      cwd: manifestFile ? path.dirname(manifestFile) : cwd,
    });
    const resolved = await resolvePublishedSkill(upstream, target.skill, cwd, seen);
    return Object.freeze({
      ...parseSkillSpecifier(normalized),
      packageName: manifest.packageName || null,
      sourceDir: resolved.sourceDir,
      manifestPath: resolved.manifestPath,
    });
  }

  if (typeof target !== 'string' || !target) {
    throw new Error(`${normalized} is not exported by ${manifest.packageName || 'the library'}`);
  }
  const url = new URL(target);
  if (url.protocol !== 'file:') throw new Error(`${normalized} does not resolve to a local packaged skill directory`);
  const sourceDir = fileURLToPath(url);
  const manifestPath = path.join(sourceDir, 'SKILL.md');
  if (!fs.existsSync(manifestPath) || !fs.statSync(manifestPath).isFile()) {
    throw new Error(`${normalized} is missing a regular SKILL.md file in the installed library`);
  }
  return Object.freeze({
    ...parseSkillSpecifier(normalized),
    packageName: manifest.packageName || null,
    sourceDir,
    manifestPath,
  });
}

export async function resolveSkill({ library, specifier, cwd = process.cwd() }) {
  const normalized = normalizeSkillSpecifier(specifier);
  const manifest = await loadSkillLibrary(library, { cwd });
  return resolvePublishedSkill(manifest, normalized, cwd, new Map());
}

export async function importSkill({ library, specifier, targetDir, cwd = process.cwd(), overwrite = false }) {
  if (typeof targetDir !== 'string' || !targetDir.trim()) throw new Error('targetDir is required');
  const skill = await resolveSkill({ library, specifier, cwd });
  const target = path.resolve(cwd, targetDir);
  if (fs.existsSync(target) && !overwrite) throw new Error(`Target already exists: ${target}`);
  const temporary = `${target}.skillshop-tmp-${process.pid}`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(temporary, { recursive: true, force: true });
  fs.cpSync(skill.sourceDir, temporary, { recursive: true, force: true });
  if (overwrite) fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(temporary, target);
  return { ...skill, targetDir: target };
}
