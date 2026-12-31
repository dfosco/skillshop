import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { parse } from 'yaml';

export const siteRoot = fileURLToPath(new URL('../../', import.meta.url));
export const libraryRoot = path.resolve(siteRoot, '..');
const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const repoPattern = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

function git(root, args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch { return ''; }
}

export function repositoryInfo(root = libraryRoot, config = JSON.parse(fs.readFileSync(path.join(siteRoot, 'gallery.config.json'), 'utf8'))) {
  const origin = git(root, ['config', '--get', 'remote.origin.url']);
  const remote = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1];
  const candidate = config.repository || process.env.GITHUB_REPOSITORY || remote;
  const repository = repoPattern.test(candidate || '') ? candidate : '';
  const branch = process.env.GITHUB_REF_NAME || git(root, ['branch', '--show-current']) || 'main';
  return { repository, branch, url: repository ? `https://github.com/${repository}` : '' };
}

function within(root, target) {
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) throw new Error('skillsDirectory escapes the library');
  let current = root;
  for (const part of rel.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Symlink not supported: ${current}`);
  }
}

export function readLibrary(root = libraryRoot) {
  root = path.resolve(root);
  const configPath = path.join(root, 'skillshop-library.json');
  within(root, configPath);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  if (config.schemaVersion !== 1 || typeof config.skillsDirectory !== 'string' || !config.skillsDirectory.trim() || path.isAbsolute(config.skillsDirectory)) {
    throw new Error('Invalid skillshop-library.json');
  }
  const directory = path.resolve(root, config.skillsDirectory);
  within(root, directory);
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw new Error(`Symlink not supported: ${entry.name}`);
    if (!entry.isDirectory() || !namePattern.test(entry.name)) continue;
    const manifest = path.join(directory, entry.name, 'SKILL.md');
    let stat;
    try { stat = fs.lstatSync(manifest); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Not a regular SKILL.md: ${manifest}`);
    const raw = fs.readFileSync(manifest, 'utf8');
    const match = raw.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
    if (!match) throw new Error(`Missing front matter: ${manifest}`);
    const data = parse(match[1], { maxAliasCount: 0 });
    if (typeof data?.metadata?.['skillshop-alias'] === 'string') continue;
    if (data?.name !== entry.name || typeof data.description !== 'string' || !data.description.trim()) throw new Error(`Invalid name or description: ${manifest}`);
    const tags = Array.isArray(data.tags) ? data.tags.filter(v => typeof v === 'string') : typeof data.tags === 'string' ? data.tags.split(',').map(v => v.trim()).filter(Boolean) : [];
    const metadata = data.metadata || {};
    const relativePath = path.relative(root, manifest).split(path.sep).join('/');
    result.push({ name: entry.name, description: data.description.trim(), body: match[2], relativePath, tags,
      author: typeof metadata.author === 'string' ? metadata.author : '',
      version: typeof metadata.version === 'string' || typeof metadata.version === 'number' ? String(metadata.version) : '' });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function gallery() {
  const config = JSON.parse(fs.readFileSync(path.join(siteRoot, 'gallery.config.json'), 'utf8'));
  const info = repositoryInfo(libraryRoot, config);
  return { title: config.title || info.repository?.split('/')[1] || path.basename(libraryRoot), description: config.description || '', ...info, skills: readLibrary() };
}

export function sourceUrl(info, relativePath) {
  return info.url ? `${info.url}/blob/${encodeURIComponent(info.branch)}/${relativePath.split('/').map(encodeURIComponent).join('/')}` : '';
}

export function installCommand(info, name) {
  const [owner, repo] = info.repository.split('/');
  if (owner && repo === 'skillshop-library') return `skillshop install @${owner}/${name}`;
  if (info.url) return `git clone ${info.url}.git && skillshop library init ./${repo} && skillshop install ${name}`;
  return `skillshop install ${name}`;
}
