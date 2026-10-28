import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { normalizeSkillSpecifier, parseSkillSpecifier, parseLibrarySkillReference } from './specifier.js';
import { SKILLSHOP_MANIFEST_FILE, SKILLSHOP_SCHEMA_VERSION } from './library.js';
import { assertInstallationOwner, writeInstallationManifest } from './installation-state.js';

async function importManifestFile(file) {
  // Content-based cache keys also invalidate in long-lived consumers when two
  // export changes land within the filesystem timestamp resolution.
  const digest = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const url = `${pathToFileURL(file).href}?skillshop=${digest}`;
  return (await import(url)).default;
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

export async function resolveSkill({ reference, library, specifier, cwd = process.cwd() }) {
  if (reference && (library !== undefined || specifier !== undefined)) {
    throw new Error('Use reference or library and specifier, not both');
  }
  const selected = reference ? parseLibrarySkillReference(reference) : { library, specifier: normalizeSkillSpecifier(specifier) };
  const normalized = selected.specifier;
  const manifest = await loadSkillLibrary(selected.library, { cwd });
  const href = manifest.skills[normalized];
  if (typeof href !== 'string' || !href) throw new Error(`${normalized} is not exported by ${manifest.packageName || 'the library'}`);
  const url = new URL(href);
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

function listSkillFiles(sourceDir, relative = '') {
  return fs.readdirSync(path.join(sourceDir, relative), { withFileTypes: true })
    .flatMap((entry) => {
      const nested = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Skill source contains an unsafe symlink: ${nested}`);
      if (entry.isDirectory()) return listSkillFiles(sourceDir, nested);
      if (!entry.isFile()) throw new Error(`Skill source contains an unsupported file: ${nested}`);
      return [nested];
    });
}

function assertSafeMergeTarget(target, relativeFile) {
  let current = target;
  for (const segment of relativeFile.split(path.sep)) {
    current = path.join(current, segment);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error(`Cannot merge through a symbolic link: ${current}`);
    }
  }
}

export async function importSkill({
  reference,
  library,
  specifier,
  targetDir,
  cwd = process.cwd(),
  overwrite = false,
  merge = false,
  ownerKind = 'package-import',
}) {
  if (targetDir !== undefined && (typeof targetDir !== 'string' || !targetDir.trim())) throw new Error('targetDir must be a nonempty path');
  if (merge && overwrite) throw new Error('merge and overwrite cannot both be enabled');
  const skill = await resolveSkill({ reference, library, specifier, cwd });
  const target = path.resolve(cwd, targetDir ?? path.join('.agents', 'skills', skill.name));
  const source = path.resolve(skill.sourceDir);
  if ([path.relative(source, target), path.relative(target, source)].some((relative) => relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)))) {
    throw new Error('skill import destination overlaps its source directory');
  }
  listSkillFiles(skill.sourceDir);
  const owner = { kind: ownerKind, id: skill.packageName || skill.sourceDir };
  const installation = assertInstallationOwner(path.dirname(target), path.basename(target), owner);
  const saveOwnership = () => {
    installation.skills[path.basename(target)] = { owner, source: { kind: 'package', package: skill.packageName, specifier: skill.specifier } };
    writeInstallationManifest(path.dirname(target), installation);
  };
  const exists = fs.existsSync(target);

  if (exists && merge) {
    if (!fs.lstatSync(target).isDirectory()) throw new Error(`Merge target is not a directory: ${target}`);
    let addedFiles = 0;
    let updatedFiles = 0;
    for (const relativeFile of listSkillFiles(skill.sourceDir)) {
      assertSafeMergeTarget(target, relativeFile);
      const sourceFile = path.join(skill.sourceDir, relativeFile);
      const destinationFile = path.join(target, relativeFile);
      if (fs.existsSync(destinationFile)) {
        if (!fs.lstatSync(destinationFile).isFile()) throw new Error(`Merge target is not a file: ${destinationFile}`);
        if (fs.readFileSync(sourceFile).equals(fs.readFileSync(destinationFile))) continue;
        fs.copyFileSync(sourceFile, destinationFile);
        updatedFiles += 1;
      } else {
        fs.mkdirSync(path.dirname(destinationFile), { recursive: true });
        fs.copyFileSync(sourceFile, destinationFile);
        addedFiles += 1;
      }
    }
    saveOwnership();
    return { ...skill, targetDir: target, installed: addedFiles > 0, updated: updatedFiles > 0, addedFiles, updatedFiles };
  }

  if (exists && !overwrite) throw new Error(`Target already exists: ${target}`);
  const temporary = `${target}.skillshop-tmp-${process.pid}`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.rmSync(temporary, { recursive: true, force: true });
  try {
    fs.cpSync(skill.sourceDir, temporary, { recursive: true, force: true });
    if (overwrite) fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(temporary, target);
    saveOwnership();
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
  return { ...skill, targetDir: target, installed: !exists, updated: exists };
}
