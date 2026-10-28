import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importSkill, resolveSkill } from './import.js';
import { normalizeSkillSpecifier, skillName } from './specifier.js';
import { assertInstallationOwner, assertRegularPath, readInstallationManifest, writeInstallationManifest, sameOwner } from './installation-state.js';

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
    ownerKind: 'package',
  });
}

export async function installDeclaredUserSkills({
  library = process.cwd(),
  userSkillsDir,
  cwd = process.cwd(),
} = {}) {
  const packageRoot = path.resolve(cwd, library);
  const declared = declaredUserSkills(packageRoot);
  const directory = path.resolve(userSkillsDir ?? path.join(os.homedir(), '.agents', 'skills'));
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const owner = { kind: 'package', id: pkg.name || packageRoot };
  // Check the complete declaration before copying its first skill.
  for (const specifier of declared) {
    const skill = await resolveSkill({ library: packageRoot, specifier, cwd });
    assertInstallationOwner(directory, skill.name, owner);
  }
  const keep = new Set(declared.map(skillName));
  const obsolete = Object.entries(readInstallationManifest(directory).skills)
    .filter(([name, entry]) => sameOwner(entry.owner, owner) && !keep.has(name)).map(([name]) => name);
  for (const name of obsolete) assertRegularPath(path.join(directory, name));
  const results = [];
  for (const specifier of declared) {
    results.push(await installUserSkill({ library: packageRoot, specifier, cwd, userSkillsDir }));
  }
  if (obsolete.length) {
    const manifest = readInstallationManifest(directory);
    for (const name of obsolete) {
      fs.rmSync(path.join(directory, name), { recursive: true, force: true });
      delete manifest.skills[name];
    }
    writeInstallationManifest(directory, manifest);
  }
  return results;
}

export function uninstallUserSkill({ library, specifier, cwd = process.cwd(), userSkillsDir = path.join(os.homedir(), '.agents', 'skills') }) {
  const packageRoot = path.resolve(cwd, library);
  const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
  const name = skillName(normalizeSkillSpecifier(specifier));
  const directory = path.resolve(userSkillsDir);
  const manifest = assertInstallationOwner(directory, name, { kind: 'package', id: pkg.name || packageRoot }, { requireOwned: true });
  fs.rmSync(path.join(directory, name), { recursive: true, force: true });
  delete manifest.skills[name];
  writeInstallationManifest(directory, manifest);
}
