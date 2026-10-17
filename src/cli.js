#!/usr/bin/env node

import path from 'node:path';
import os from 'node:os';
import { buildSkillLibrary, initSkillLibrary, readSkillLibrary, validateSkillLibrary } from './library.js';
import { exportSkill, reexportSkill, unexportSkill } from './export.js';
import { importSkill, resolveSkill } from './import.js';
import { installDeclaredUserSkills } from './user-install.js';
import { reconcileLegacyState, runLegacyCli } from './legacy-cli.js';
import { parseLibrarySkillReference, skillName } from './specifier.js';

function help() {
  console.log(`
Library commands:

  skillshop library init
  skillshop library list
  skillshop export skill:<name> <directory>
  skillshop export skill:<name> --from <package> [--skill skill:<source-name>]
  skillshop unexport skill:<name>
  skillshop validate
  skillshop build
  skillshop resolve <library>:<skill>
  skillshop import <library>:<skill> [--global] [--to <directory>] [--force]
  skillshop install-user [package-dir] [--if-global] [--to <skills-dir>]

A library publishes skills by portable specifier, for example skill:review.
Import uses the short <library>:<skill> form and copies to .agents/skills/<skill> by default.
--global copies to ~/.agents/skills/<skill> and replaces an existing directory.`);
}

function flag(args, name) {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
}

function librarySelection(args, usage) {
  if (args.length === 1) return { reference: args[0] };
  if (args.length === 2 && args[1].startsWith('skill:')) {
    return { library: args[0], specifier: args[1] };
  }
  throw new Error(usage);
}

const libraryCommands = new Set(['export', 'unexport', 'validate', 'build', 'resolve', 'import', 'install-user']);

async function main(argv, { libraryNamespace = false } = {}) {
  const [command, ...args] = argv;
  if (!libraryNamespace && command === 'library') {
    if (args[0] === 'init' || args[0] === 'list') return main(args, { libraryNamespace: true });
    if (!args.length || args[0] === '--help' || args[0] === '-h') return help();
    throw new Error('Usage: skillshop library init | list');
  }
  if (!libraryNamespace && (!command || command === '--help' || command === '-h' || command === 'help')) {
    await runLegacyCli(['--help']);
    return help();
  }
  if (!libraryNamespace && (command === '--version' || command === '-v')) return runLegacyCli(argv);
  if (!libraryNamespace && !libraryCommands.has(command)) return runLegacyCli(argv);

  if (command === 'init') {
    initSkillLibrary();
    console.log(`Initialized ${path.resolve('skillshop.library.json')}`);
    return;
  }
  if (command === 'export') {
    if (args.length < 2) throw new Error('Usage: skillshop export skill:<name> <directory> | --from <package> [--skill skill:<source-name>]');
    const from = flag(args, '--from');
    const result = from
      ? reexportSkill({ specifier: args[0], from, importedSpecifier: flag(args, '--skill') || args[0] })
      : exportSkill({ specifier: args[0], source: args[1] });
    console.log(result.kind === 'import'
      ? `${result.specifier} -> ${result.from}#${result.importedSpecifier}`
      : `${result.specifier} -> ${result.source}`);
    return;
  }
  if (command === 'unexport') {
    if (args.length !== 1) throw new Error('Usage: skillshop unexport skill:<name>');
    console.log(unexportSkill({ specifier: args[0] }) ? `Removed ${args[0]}` : `${args[0]} was not exported`);
    return;
  }
  if (command === 'list') {
    const library = readSkillLibrary(process.cwd(), { required: true });
    for (const [specifier, source] of Object.entries(library.exports)) {
      console.log(typeof source === 'string' ? `${specifier} -> ${source}` : `${specifier} -> ${source.from}#${source.skill}`);
    }
    return;
  }
  if (command === 'validate') {
    const result = validateSkillLibrary();
    console.log(`Valid ${result.packageName}: ${result.skills.length} skill(s)`);
    return;
  }
  if (command === 'build') {
    const result = buildSkillLibrary();
    console.log(`Built ${result.packageName}: ${result.skills.length} skill(s)`);
    return;
  }
  if (command === 'resolve') {
    const selection = librarySelection(args, 'Usage: skillshop resolve <library>:<skill>');
    console.log(JSON.stringify(await resolveSkill(selection), null, 2));
    return;
  }
  if (command === 'import') {
    const usage = 'Usage: skillshop import <library>:<skill> [--global] [--to <directory>] [--force]';
    const positional = [];
    let targetDir;
    let globalInstall = false;
    let force = false;
    for (let index = 0; index < args.length; index += 1) {
      const argument = args[index];
      if (argument === '--to') {
        targetDir = args[++index];
        if (!targetDir || targetDir.startsWith('--')) throw new Error(usage);
      } else if (argument === '--global' || argument === '-g') globalInstall = true;
      else if (argument === '--force') force = true;
      else if (argument.startsWith('-')) throw new Error(usage);
      else positional.push(argument);
    }
    const selection = librarySelection(positional, usage);
    if (globalInstall && targetDir) throw new Error('--global and --to cannot be combined');
    const name = selection.reference
      ? parseLibrarySkillReference(selection.reference).name
      : skillName(selection.specifier);
    const result = await importSkill({
      ...selection,
      targetDir: globalInstall ? path.join(os.homedir(), '.agents', 'skills', name) : targetDir,
      overwrite: force || globalInstall,
    });
    console.log(`${result.specifier} -> ${result.targetDir}`);
    return;
  }
  if (command === 'install-user') {
    if (args.includes('--if-global') && process.env.npm_config_global !== 'true') {
      console.log('Skipped user skills: this is not a global npm install');
      return;
    }
    const library = args[0] && !args[0].startsWith('--') ? args[0] : '.';
    const userSkillsDir = flag(args, '--to') || undefined;
    const results = await installDeclaredUserSkills({ library, userSkillsDir });
    for (const result of results) console.log(`${result.specifier} -> ${result.targetDir}${result.updated ? ' (updated)' : ''}`);
    return;
  }
  throw new Error(`Unknown library command: ${command}`);
}

const argv = process.argv.slice(2);
const usingLibraryCommands = argv[0] === 'library' || libraryCommands.has(argv[0]);

try {
  if (usingLibraryCommands) reconcileLegacyState();
  try {
    await main(argv);
  } finally {
    if (usingLibraryCommands) reconcileLegacyState();
  }
} catch (error) {
  console.error(`skillshop: ${error.message}`);
  process.exitCode = 1;
}
