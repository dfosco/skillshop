import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPath = path.join(repositoryRoot, 'src', 'cli.js');

function writeSkill(directory, name, contents) {
  const skillDirectory = path.join(directory, name);
  fs.mkdirSync(skillDirectory, { recursive: true });
  fs.writeFileSync(path.join(skillDirectory, 'SKILL.md'), contents);
  return path.join(skillDirectory, 'SKILL.md');
}

function snapshot(filePaths) {
  return filePaths.map((filePath) => ({
    path: filePath,
    contents: fs.readFileSync(filePath),
    mode: fs.statSync(filePath).mode & 0o777
  }));
}

test('failed qualified installs bypass unrelated reconciliation for commands and aliases', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-qualified-install-'));
  const project = path.join(root, 'project');
  const home = path.join(root, 'home');
  const stateHome = path.join(home, '.skillshop');
  const library = path.join(root, 'library');
  const fakeBin = path.join(root, 'bin');
  const gitLog = path.join(root, 'git.log');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(stateHome, { recursive: true });
  fs.mkdirSync(path.join(library, 'skills', 'authored'), { recursive: true });
  fs.mkdirSync(fakeBin, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: project });

  fs.writeFileSync(path.join(library, 'skillshop-library.json'), '{"schemaVersion":1,"skillsDirectory":"skills"}\n');
  const sourceManifest = writeSkill(library, 'skills/authored', '---\nname: authored\ndescription: Kept source.\n---\n');
  fs.writeFileSync(path.join(stateHome, 'library-selection.json'), `${JSON.stringify({ selectionVersion: 1, root: library })}\n`);

  const malformedLock = path.join(project, '.skillshop-lock');
  const malformedRegistry = path.join(stateHome, 'repositories.json');
  const malformedGlobal = path.join(stateHome, 'global-skills.json');
  fs.writeFileSync(malformedLock, 'preserve malformed project lock\n');
  fs.writeFileSync(malformedRegistry, 'preserve malformed repository registry\n');
  fs.writeFileSync(malformedGlobal, 'preserve malformed global manifest\n');

  const localOutput = writeSkill(path.join(project, '.agents', 'skills'), 'authored-copy', '---\nname: authored-copy\ndescription: Existing project output.\n---\n');
  const globalOutput = writeSkill(path.join(home, '.agents', 'skills'), 'authored-copy', '---\nname: authored-copy\ndescription: Existing global output.\n---\n');
  const fakeGit = path.join(fakeBin, 'git');
  fs.writeFileSync(fakeGit, '#!/bin/sh\nif [ "$1" = "init" ]; then exec "$SKILLSHOP_REAL_GIT" "$@"; fi\nprintf "%s\\n" "$*" >> "$SKILLSHOP_TEST_GIT_LOG"\nprintf "fixture fetch unavailable\\n" >&2\nexit 1\n');
  fs.chmodSync(fakeGit, 0o755);

  const protectedPaths = [
    path.join(library, 'skillshop-library.json'), sourceManifest,
    path.join(stateHome, 'library-selection.json'), malformedLock,
    malformedRegistry, malformedGlobal, localOutput, globalOutput
  ];
  const before = snapshot(protectedPaths);
  const env = {
    ...process.env,
    HOME: home,
    SKILLSHOP_HOME: stateHome,
    PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
    SKILLSHOP_TEST_GIT_LOG: gitLog,
    SKILLSHOP_REAL_GIT: execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
  };

  try {
    for (const args of [
      ['install', '@alice/missing'],
      ['--global', 'install', '@alice/missing'],
      ['-g', 'i', '@alice/missing'],
      ['add', '@alice/missing'],
      ['install', '@alice/missing', '--global']
    ]) {
      fs.rmSync(gitLog, { force: true });
      const result = spawnSync(process.execPath, [cliPath, ...args], { cwd: project, encoding: 'utf8', env });
      assert.equal(result.status, 1, `${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, /Git ls-remote failed: fixture fetch unavailable/);
      assert.match(fs.readFileSync(gitLog, 'utf8'), /ls-remote/);
      assert.deepEqual(snapshot(protectedPaths), before, `unexpected write during ${args.join(' ')}`);
    }

    for (const args of [
      ['install', 'alice/missing'],
      ['--global', 'install', 'alice/missing'],
      ['i', '@alice'],
      ['add', '@alice//missing', '--global'],
      ['--global', 'add', '@@alice/missing']
    ]) {
      fs.rmSync(gitLog, { force: true });
      const result = spawnSync(process.execPath, [cliPath, ...args], { cwd: project, encoding: 'utf8', env });
      assert.equal(result.status, 1, `${args.join(' ')}\n${result.stdout}\n${result.stderr}`);
      assert.match(result.stderr, /invalid GitHub skill reference|prefix remote references with @/);
      assert.equal(fs.existsSync(gitLog), false, `invalid reference reached Git during ${args.join(' ')}`);
      assert.deepEqual(snapshot(protectedPaths), before, `invalid reference mutated state during ${args.join(' ')}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
