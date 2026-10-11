import fs from 'node:fs';
import path from 'node:path';
import { clipsSkill, loopzSkill } from '@dfosco/clips/skills';

const importedDescriptors = [
  ['@dfosco/clips', clipsSkill],
  ['@dfosco/clips', loopzSkill],
];

function importedSource(packageName, descriptor) {
  if (!descriptor || typeof descriptor !== 'object') {
    throw new Error(`invalid imported skill descriptor from ${packageName}`);
  }
  const { name, sourceDir } = descriptor;
  if (typeof name !== 'string' || !name.trim()) {
    throw new Error(`imported skill from ${packageName} has no name`);
  }
  if (typeof sourceDir !== 'string' || !path.isAbsolute(sourceDir)) {
    throw new Error(`imported skill ${name} from ${packageName} has no absolute sourceDir`);
  }
  const manifestPath = descriptor.manifestPath || path.join(sourceDir, 'SKILL.md');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`imported skill ${name} from ${packageName} is missing SKILL.md`);
  }
  return { name, sourceDir, manifestPath, origin: packageName, imported: true };
}

export function importedSkillSources() {
  return importedDescriptors.map(([packageName, descriptor]) => importedSource(packageName, descriptor));
}

export function skillSources(localRoot) {
  const sources = new Map();

  if (fs.existsSync(localRoot)) {
    for (const entry of fs.readdirSync(localRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const sourceDir = path.join(localRoot, entry.name);
      const manifestPath = path.join(sourceDir, 'SKILL.md');
      if (!fs.existsSync(manifestPath)) continue;
      sources.set(entry.name, {
        name: entry.name,
        sourceDir,
        manifestPath,
        origin: 'skillshop',
        imported: false,
      });
    }
  }

  for (const imported of importedSkillSources()) {
    if (sources.has(imported.name)) {
      const local = sources.get(imported.name);
      throw new Error(
        `skill ${imported.name} is defined twice: ${local.sourceDir} and ${imported.origin}`,
      );
    }
    sources.set(imported.name, imported);
  }

  return sources;
}

export function resolveSkillSource(name, localRoot, { required = true } = {}) {
  const source = skillSources(localRoot).get(name) || null;
  if (!source && required) throw new Error(`unknown skill: ${name}`);
  return source;
}
