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
