import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runNpm(cwd, args, env) {
  return execFileSync('npm', args, { cwd, encoding: 'utf8', env });
}

test('packed local dev dependency runs project agents scripts from an isolated consumer', () => {
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-package-consumer-'));
  const packageDirectory = path.join(temporaryRoot, 'package');
  const consumer = path.join(temporaryRoot, 'consumer');
  const home = path.join(temporaryRoot, 'home');
  const npmCache = path.join(temporaryRoot, 'npm-cache');
  const outsideAgents = path.join(temporaryRoot, 'AGENTS.md');
  fs.mkdirSync(packageDirectory);
  fs.mkdirSync(consumer);
  fs.mkdirSync(home);
  fs.mkdirSync(npmCache);
  fs.writeFileSync(outsideAgents, 'outside boundary\n');
  fs.writeFileSync(path.join(home, '.npmrc'), '');

  const env = {
    ...process.env,
    HOME: home,
    SKILLSHOP_HOME: path.join(home, '.skillshop'),
    npm_config_cache: npmCache,
    npm_config_userconfig: path.join(home, '.npmrc'),
    npm_config_offline: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
    npm_config_progress: 'false'
  };

  try {
    const sourcePackage = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));
    for (const hook of ['preinstall', 'install', 'postinstall', 'prepare']) {
      assert.equal(sourcePackage.scripts?.[hook], undefined, `unexpected ${hook} lifecycle hook`);
    }

    runNpm(repositoryRoot, ['pack', '--pack-destination', packageDirectory, '--ignore-scripts', '--silent'], env);
    const tarball = path.join(packageDirectory, `${sourcePackage.name}-${sourcePackage.version}.tgz`);
    assert.ok(fs.existsSync(tarball), 'npm pack should produce the candidate tarball');

    const consumerManifest = {
      name: 'skillshop-agents-consumer-smoke',
      version: '1.0.0',
      private: true,
      scripts: {
        'agents:init': 'skillshop agents init',
        agents: 'skillshop agents',
        'agents:check': 'skillshop agents --check'
      }
    };
    fs.writeFileSync(path.join(consumer, 'package.json'), `${JSON.stringify(consumerManifest, null, 2)}\n`);
    runNpm(consumer, ['install', '--save-dev', '--offline', '--no-audit', '--no-fund', '--ignore-scripts', tarball], env);

    const installedManifest = JSON.parse(fs.readFileSync(path.join(consumer, 'package.json'), 'utf8'));
    assert.ok(installedManifest.devDependencies?.[sourcePackage.name]);
    const installedPackage = path.join(consumer, 'node_modules', sourcePackage.name);
    const installedCli = path.join(installedPackage, 'src', 'cli.js');
    const localBinary = path.join(consumer, 'node_modules', '.bin', 'skillshop');
    assert.ok(fs.existsSync(installedCli), 'the packed package must include the CLI runtime');
    assert.ok(fs.existsSync(path.join(installedPackage, 'agents-content', 'AGENTS.md')));
    assert.equal(fs.realpathSync(localBinary), fs.realpathSync(installedCli), 'npm scripts must resolve the consumer-local binary');

    const templatePath = path.join(consumer, '.agents', 'instructions', 'AGENTS.template.md');
    const sourceDirectory = path.dirname(templatePath);
    const outputPath = path.join(consumer, 'AGENTS.md');
    assert.ok(!fs.existsSync(outputPath));
    runNpm(consumer, ['run', 'agents:init'], env);
    assert.ok(fs.existsSync(templatePath));
    assert.ok(fs.existsSync(outputPath), 'init should create the missing project output');
    assert.equal(fs.readFileSync(outsideAgents, 'utf8'), 'outside boundary\n');

    fs.writeFileSync(
      templatePath,
      '# Consumer project\n\n{{ include "team.block.md" }}\n\n{{ blocks }}\n'
    );
    fs.writeFileSync(path.join(sourceDirectory, 'team.block.md'), 'Team policy v1\n');
    fs.writeFileSync(path.join(sourceDirectory, 'aggregate.block.md'), 'Aggregate policy v1\n');
    runNpm(consumer, ['run', 'agents'], env);
    let rendered = fs.readFileSync(outputPath, 'utf8');
    assert.match(rendered, /Team policy v1/);
    assert.match(rendered, /Aggregate policy v1/);
    assert.doesNotMatch(rendered, /### Baseline tone/);
    runNpm(consumer, ['run', 'agents:check'], env);

    fs.writeFileSync(path.join(sourceDirectory, 'aggregate.block.md'), 'Aggregate policy v2\n');
    const staleCheck = spawnSync('npm', ['run', 'agents:check'], {
      cwd: consumer,
      encoding: 'utf8',
      env
    });
    assert.equal(staleCheck.status, 1, staleCheck.stdout);
    assert.match(`${staleCheck.stdout}\n${staleCheck.stderr}`, /stale/);
    assert.equal(fs.readFileSync(outputPath, 'utf8'), rendered, 'a stale check must not rewrite generated output');

    runNpm(consumer, ['run', 'agents'], env);
    rendered = fs.readFileSync(outputPath, 'utf8');
    assert.match(rendered, /Aggregate policy v2/);
    runNpm(consumer, ['run', 'agents:check'], env);

    fs.rmSync(outputPath);
    runNpm(consumer, ['run', 'agents'], env);
    assert.ok(fs.existsSync(outputPath), 'render should recreate missing project output');
    runNpm(consumer, ['run', 'agents:check'], env);
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
