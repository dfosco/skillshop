import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importSkill } from './import.js';
import { normalizeSkillSpecifier, skillName } from './specifier.js';

function declaredUserSkills(packageRoot) {
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const declared = pkg.skillshop?.userInstall ?? [];
  if (!Array.isArray(declared) || new Set(declared).size !== declared.length ||
      declared.some((specifier) => {
        try { return normalizeSkillSpecifier(specifier) !== specifier; }
        catch { return true; }
      })) {
    throw new Error('package.json#skillshop.userInstall must list unique skill specifiers');
  }
  return declared;
}

export async function installUserSkill({
  library,
  specifier,
  cwd = process.cwd(),
  userSkillsDir = path.join(os.homedir(), '.agents', 'skills'),
}) {
  const normalized = normalizeSkillSpecifier(specifier);
  return importSkill({
    library,
    specifier: normalized,
    targetDir: path.resolve(userSkillsDir, skillName(normalized)),
    cwd,
    overwrite: true,
  });
}

export async function installDeclaredUserSkills({
  library = process.cwd(),
  userSkillsDir,
  cwd = process.cwd(),
} = {}) {
  const packageRoot = path.resolve(cwd, library);
  const declared = declaredUserSkills(packageRoot);
  const results = [];
  for (const specifier of declared) {
    results.push(await installUserSkill({ library: packageRoot, specifier, cwd, userSkillsDir }));
  }
  return results;
}
