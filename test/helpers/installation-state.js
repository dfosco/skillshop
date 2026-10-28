import fs from 'node:fs';
import path from 'node:path';

const agents = ['.agents', '.github', '.codex', '.claude', '.copilot'];
export const projectManifest = (root) => path.join(root, '.agents', 'skills', '.skillshop-lock');
export const globalManifest = (home) => path.join(home, '.agents', 'skills', '.skillshop-lock');

// Existing behavioral tests compare a collection of installed copies. This is a
// test-only view over the directory-local records, not an on-disk aggregate.
export function readProjectState(root) {
  const skills = {};
  for (const agent of agents) {
    const file = path.join(root, agent, 'skills', '.skillshop-lock');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [name, entry] of Object.entries(manifest.skills)) {
      if (entry.owner.kind !== 'skillshop') continue;
      const previous = skills[name];
      skills[name] = { ...entry, paths: [...(previous?.paths ?? []), `${agent}/skills/${name}`].sort() };
    }
  }
  return { lockfileVersion: 2, registry: 'local', skills: Object.fromEntries(Object.entries(skills).sort(([a],[b]) => a.localeCompare(b))) };
}

export function readGlobalState(home) {
  const skills = {};
  for (const agent of agents) {
    const file = path.join(home, agent, 'skills', '.skillshop-lock');
    if (!fs.existsSync(file)) continue;
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [name, entry] of Object.entries(manifest.skills)) {
      if (entry.owner.kind !== 'skillshop') continue;
      const target = path.join(home, agent, 'skills', name);
      skills[name] ??= { paths: [], copies: {} };
      skills[name].paths.push(target);
      skills[name].copies[target] = entry;
    }
  }
  return { lockfileVersion: 2, registry: 'local', skills };
}

export function seedLegacyProject(root, state, name = '.skillshop-lock') {
  fs.writeFileSync(path.join(root, name), JSON.stringify(state, null, 2));
  for (const agent of agents) fs.rmSync(path.join(root, agent, 'skills', '.skillshop-lock'), { force: true });
}
