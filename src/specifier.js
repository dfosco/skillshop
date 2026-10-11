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
