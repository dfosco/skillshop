import fs from 'node:fs';
import path from 'node:path';
import { buildSkillLibrary, initSkillLibrary, readSkillLibrary, resolveLocalSkill, validateSkillLibrary, writeSkillLibrary } from './library.js';
import { normalizeSkillSpecifier } from './specifier.js';

function packageDependencies(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(path.resolve(root), 'package.json'), 'utf8'));
  return new Set(Object.keys({
    ...(pkg.dependencies || {}),
    ...(pkg.optionalDependencies || {}),
    ...(pkg.peerDependencies || {}),
  }));
}

function updateLibrary(root, mutate) {
  initSkillLibrary(root);
  const previous = readSkillLibrary(root, { required: true });
  const next = { ...previous, exports: { ...previous.exports } };
  mutate(next);
  writeSkillLibrary(root, next);
  try {
    return buildSkillLibrary(root);
  } catch (error) {
    writeSkillLibrary(root, previous);
    throw error;
  }
}

export function exportSkill({ root = process.cwd(), specifier, source }) {
  const normalized = normalizeSkillSpecifier(specifier);
  resolveLocalSkill(root, normalized, { schemaVersion: 1, exports: { [normalized]: source } });
  const result = updateLibrary(root, (library) => { library.exports[normalized] = source; });
  return result.skills.find((skill) => skill.specifier === normalized);
}

export function reexportSkill({ root = process.cwd(), specifier, from, importedSpecifier = specifier }) {
  const normalized = normalizeSkillSpecifier(specifier);
  const imported = normalizeSkillSpecifier(importedSpecifier);
  if (typeof from !== 'string' || !from.trim()) throw new Error('from package is required');
  const packageName = from.trim();
  if (!packageDependencies(root).has(packageName)) {
    throw new Error(`Re-export ${normalized} requires ${packageName} in dependencies, optionalDependencies, or peerDependencies`);
  }
  const result = updateLibrary(root, (library) => {
    library.exports[normalized] = { from: packageName, skill: imported };
  });
  return result.skills.find((skill) => skill.specifier === normalized);
}

export function unexportSkill({ root = process.cwd(), specifier }) {
  const normalized = normalizeSkillSpecifier(specifier);
  const library = readSkillLibrary(root, { required: true });
  if (!Object.hasOwn(library.exports, normalized)) return false;
  delete library.exports[normalized];
  writeSkillLibrary(root, library);
  buildSkillLibrary(root);
  return true;
}

export { buildSkillLibrary, initSkillLibrary, validateSkillLibrary };
