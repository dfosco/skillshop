#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { buildSkillLibrary, initSkillLibrary, readSkillLibrary, validateSkillLibrary } from './library.js';
import { exportSkill, reexportSkill, unexportSkill } from './export.js';
import { importSkill, resolveSkill } from './import.js';
import { installDeclaredUserSkills } from './user-install.js';

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

function help() {
  console.log(`skillshop v${VERSION} — build and consume portable skill libraries

Usage:
  skillshop init
  skillshop export skill:<name> <directory>
  skillshop export skill:<name> --from <package> [--skill skill:<source-name>]
  skillshop unexport skill:<name>
  skillshop list
  skillshop validate
  skillshop build
  skillshop resolve <library> skill:<name>
  skillshop import <library> skill:<name> --to <directory> [--force]
  skillshop install-user [package-dir] [--if-global] [--to <skills-dir>]

A library publishes skills by portable specifier, for example skill:review.
Consumers resolve the same specifier regardless of where the library stores SKILL.md.`);
}

function flag(args, name) {
  const index = args.indexOf(name);
  return index === -1 ? null : args[index + 1];
}

async function main(argv) {
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') return help();
  if (command === '--version' || command === '-v') return console.log(`skillshop v${VERSION}`);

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
    if (args.length !== 2) throw new Error('Usage: skillshop resolve <library> skill:<name>');
    console.log(JSON.stringify(await resolveSkill({ library: args[0], specifier: args[1] }), null, 2));
    return;
  }
  if (command === 'import') {
    if (args.length < 2) throw new Error('Usage: skillshop import <library> skill:<name> --to <directory> [--force]');
    const targetDir = flag(args, '--to');
    if (!targetDir) throw new Error('--to <directory> is required');
    const result = await importSkill({ library: args[0], specifier: args[1], targetDir, overwrite: args.includes('--force') });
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
  throw new Error(`Unknown command: ${command}`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`skillshop: ${error.message}`);
  process.exitCode = 1;
});
