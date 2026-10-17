const SKILL_SPECIFIER = /^skill:([a-z0-9][a-z0-9._-]*)$/;

export function parseSkillSpecifier(value) {
  if (typeof value !== 'string') throw new TypeError('skill specifier must be a string');
  const match = value.trim().match(SKILL_SPECIFIER);
  if (!match) throw new Error(`Invalid skill specifier: ${value}. Expected skill:<name>`);
  return Object.freeze({ specifier: `skill:${match[1]}`, name: match[1] });
}

export function normalizeSkillSpecifier(value) {
  return parseSkillSpecifier(value).specifier;
}

export function skillName(value) {
  return parseSkillSpecifier(value).name;
}

export function parseLibrarySkillReference(value) {
  if (typeof value !== 'string') throw new TypeError('library skill reference must be a string');
  const separator = value.lastIndexOf(':');
  if (separator <= 0 || separator === value.length - 1) {
    throw new Error(`Invalid library skill reference: ${value}. Expected <library>:<skill>`);
  }
  const library = value.slice(0, separator);
  const skill = parseSkillSpecifier(`skill:${value.slice(separator + 1)}`);
  return Object.freeze({ library, specifier: skill.specifier, name: skill.name });
}
