import { buildSkillLibrary, initSkillLibrary, readSkillLibrary, validateSkillLibrary, writeSkillLibrary } from './library.js';
import { normalizeSkillSpecifier } from './specifier.js';

export function exportSkill({ root = process.cwd(), specifier, source }) {
  const normalized = normalizeSkillSpecifier(specifier);
  initSkillLibrary(root);
  const library = readSkillLibrary(root, { required: true });
  library.exports[normalized] = source;
  writeSkillLibrary(root, library);
  return buildSkillLibrary(root).skills.find((skill) => skill.specifier === normalized);
}

export function reexportSkill({ root = process.cwd(), specifier, from, importedSpecifier = specifier }) {
  const normalized = normalizeSkillSpecifier(specifier);
  const imported = normalizeSkillSpecifier(importedSpecifier);
  if (typeof from !== 'string' || !from.trim()) throw new Error('from package is required');
  initSkillLibrary(root);
  const library = readSkillLibrary(root, { required: true });
  library.exports[normalized] = { from: from.trim(), skill: imported };
  writeSkillLibrary(root, library);
  return buildSkillLibrary(root).skills.find((skill) => skill.specifier === normalized);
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
