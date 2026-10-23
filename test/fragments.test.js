import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  AgentsInstructionsError,
  applyInstructions,
  composeAgentsInstructions
} from '../src/agents-instructions.js';
import { legacyAgentsContent } from '../src/legacy-agents-content.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bundledContent = path.join(repositoryRoot, 'agents-content');
const packageJson = JSON.parse(fs.readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8'));

function withContentDirectory(files, run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-fragments-'));
  try {
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(directory, name), content);
    }
    run(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function throwsAgentsInstructions(fn, pattern) {
  assert.throws(fn, (error) => error instanceof AgentsInstructionsError && pattern.test(error.message));
}

function compose(files) {
  let result;
  withContentDirectory(files, (directory) => {
    result = composeAgentsInstructions(directory);
  });
  return result.content;
}

test('renders explicit named fragments at their declared positions', () => {
  const content = compose({
    'AGENTS.md': 'A\n\n{{ fragments["b.block.md"] }}\n\nC\n\n{{ fragments[\'d.block.md\'] }}\n',
    'b.block.md': 'B\n',
    'd.block.md': 'D\n'
  });
  assert.equal(content, 'A\n\nB\n\nC\n\nD\n');
});

test('include renders quoted filenames at their declared positions', () => {
  const content = compose({
    'AGENTS.md': `A\n\n{{ include "b.block.md" }}\n\nC\n\n{{include   'd.block.md'}}\n`,
    'b.block.md': 'B\n',
    'd.block.md': 'D\n'
  });
  assert.equal(content, 'A\n\nB\n\nC\n\nD\n');
});

test('includes and legacy references share aggregate exclusion and preserve repeats', () => {
  const content = compose({
    'AGENTS.md': '{{ blocks }}\n{{ include "b.block.md" }} {{ fragments["c.block.md"] }} {{ include "b.block.md" }}\n',
    'a.block.md': 'A\n',
    'b.block.md': 'B\n',
    'c.block.md': 'C\n'
  });
  assert.equal(content, 'A\nB C B\n');
});

test('include inserts block contents literally', () => {
  const content = compose({
    'AGENTS.md': '{{ include "b.block.md" }}\n',
    'b.block.md': 'keep {{ include "missing.block.md" }} and {{ blocks }} literal\n'
  });
  assert.equal(content, 'keep {{ include "missing.block.md" }} and {{ blocks }} literal\n');
});

test('invalid include expressions report the source line and preferred syntax', () => {
  const expressions = [
    'include b.block.md',
    'include "b.block.md\'',
    'include ""',
    'include"b.block.md"',
    'include "b.block.md" extra',
    'include "../b.block.md"',
    'include "nested/b.block.md"',
    'include "nested\\b.block.md"'
  ];
  for (const expression of expressions) {
    withContentDirectory({ 'AGENTS.md': `A\n{{ ${expression} }}\n` }, (directory) => {
      throwsAgentsInstructions(
        () => composeAgentsInstructions(directory),
        /invalid fragment reference .* at line 2.*use \{\{ include "name\.block\.md" \}\}/
      );
    });
  }
});

test('include rejects missing fragments and existing non-block files', () => {
  withContentDirectory({ 'AGENTS.md': '{{ include "missing.block.md" }}\n' }, (directory) => {
    throwsAgentsInstructions(() => composeAgentsInstructions(directory), /missing fragment: missing\.block\.md/);
  });
  withContentDirectory(
    { 'AGENTS.md': '{{ include "notes.txt" }}\n', 'notes.txt': 'N\n' },
    (directory) => {
      throwsAgentsInstructions(() => composeAgentsInstructions(directory), /not a \*\.block\.md fragment/);
    }
  );
});

test('aggregate renders unreferenced blocks in deterministic filename order', () => {
  const content = compose({
    'AGENTS.md': '{{ blocks }}\n',
    '010_first.block.md': 'A\n',
    '002_second.block.md': 'C\n',
    '0010_zero-padded.block.md': 'B\n'
  });
  assert.equal(content, 'B\n\nC\n\nA\n');
});

test('an explicit reference after the aggregate placeholder still excludes that fragment', () => {
  const content = compose({
    'AGENTS.md': '{{ blocks }}\n\n{{ fragments["b.block.md"] }}\n',
    'a.block.md': 'A\n',
    'b.block.md': 'B\n'
  });
  assert.equal(content, 'A\n\nB\n');
});

test('templates without placeholders keep their base content', () => {
  const content = compose({
    'AGENTS.md': 'A\nB\n',
    'a.block.md': 'A\n'
  });
  assert.equal(content, 'A\nB\n');
});

test('repeated named references render at every position and stay out of the aggregate', () => {
  const content = compose({
    'AGENTS.md': 'P {{ fragments["b.block.md"] }} M {{ blocks }} {{ fragments["b.block.md"] }}\n',
    'a.block.md': 'A\n',
    'b.block.md': 'B\n'
  });
  assert.equal(content, 'P B M A B\n');
});

test('block contents are inserted verbatim without recursive interpretation', () => {
  const content = compose({
    'AGENTS.md': '{{ fragments["b.block.md"] }}\n',
    'a.block.md': 'A\n',
    'b.block.md': 'keep {{ blocks }} and {{ fragments["a.block.md"] }} literal\n'
  });
  assert.equal(content, 'keep {{ blocks }} and {{ fragments["a.block.md"] }} literal\n');
});

test('an empty aggregate renders nothing', () => {
  const content = compose({ 'AGENTS.md': 'A\n\n{{ blocks }}\nB\n' });
  assert.equal(content, 'A\n\n\nB\n');
});

test('non-block files, nested blocks, and the base template stay out of the aggregate', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-fragments-'));
  try {
    fs.writeFileSync(path.join(directory, 'AGENTS.md'), '{{ blocks }}\n');
    fs.writeFileSync(path.join(directory, 'a.block.md'), 'A\n');
    fs.writeFileSync(path.join(directory, 'notes.txt'), 'N\n');
    fs.mkdirSync(path.join(directory, 'nested'));
    fs.writeFileSync(path.join(directory, 'nested', 'b.block.md'), 'B\n');

    assert.equal(composeAgentsInstructions(directory).content, 'A\n');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a missing fragment fails composition', () => {
  withContentDirectory({ 'AGENTS.md': '{{ fragments["missing.block.md"] }}\n' }, (directory) => {
    throwsAgentsInstructions(() => composeAgentsInstructions(directory), /missing fragment: missing\.block\.md/);
  });
});

test('a reference to a file that is not a block fails composition', () => {
  withContentDirectory(
    { 'AGENTS.md': '{{ fragments["notes.txt"] }}\n', 'notes.txt': 'N\n' },
    (directory) => {
      throwsAgentsInstructions(
        () => composeAgentsInstructions(directory),
        /not a \*\.block\.md fragment/
      );
    }
  );
});

test('an unknown placeholder expression fails composition', () => {
  withContentDirectory({ 'AGENTS.md': 'A {{ nope }}\n' }, (directory) => {
    throwsAgentsInstructions(
      () => composeAgentsInstructions(directory),
      /invalid fragment reference \{\{ nope \}\} at line 1/
    );
  });
});

test('a missing base template fails composition', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'skillshop-fragments-'));
  try {
    throwsAgentsInstructions(() => composeAgentsInstructions(directory), /missing agents base template/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('composed bundled instructions preserve the legacy wording and order', () => {
  assert.equal(composeAgentsInstructions(bundledContent).content.trimEnd(), legacyAgentsContent);
});

test('appends a managed block to existing instructions', () => {
  const composed = 'composed guidance';
  const result = applyInstructions('user instructions\n', composed, packageJson.version);
  assert.equal(result.action, 'installed');
  assert.equal(
    result.text,
    `user instructions\n\n<!-- skillshop agents: begin v${packageJson.version} -->\n${composed}\n<!-- skillshop agents: end -->\n`
  );
});

test('refresh replaces managed block content and preserves surrounding user content', () => {
  const version = packageJson.version;
  const existing = [
    'before',
    '',
    '<!-- skillshop agents: begin v0.0.1 -->',
    'stale guidance',
    '<!-- skillshop agents: end -->',
    '',
    'after'
  ].join('\n');
  const result = applyInstructions(existing, 'fresh guidance', version);
  assert.equal(result.action, 'refreshed');
  assert.equal(
    result.text,
    `before\n\n<!-- skillshop agents: begin v${version} -->\nfresh guidance\n<!-- skillshop agents: end -->\n\nafter`
  );
});

test('an unchanged managed block rerun makes no changes', () => {
  const composed = 'composed guidance';
  const existing = `<!-- skillshop agents: begin v${packageJson.version} -->\n${composed}\n<!-- skillshop agents: end -->\n`;
  const result = applyInstructions(existing, composed, packageJson.version);
  assert.equal(result.action, 'unchanged');
  assert.equal(result.text, existing);
});

test('changed content within the same version still refreshes', () => {
  const version = packageJson.version;
  const existing = `before\n\n<!-- skillshop agents: begin v${version} -->\nstale\n<!-- skillshop agents: end -->\n`;
  const result = applyInstructions(existing, 'fresh', version);
  assert.equal(result.action, 'refreshed');
  assert.equal(
    result.text,
    `before\n\n<!-- skillshop agents: begin v${version} -->\nfresh\n<!-- skillshop agents: end -->\n`
  );
});

test('malformed managed block markers are rejected', () => {
  const withoutEnd = `before\n\n<!-- skillshop agents: begin v${packageJson.version} -->\nguidance\n`;
  throwsAgentsInstructions(() => applyInstructions(withoutEnd, 'fresh', packageJson.version), /markers are malformed/);
});

test('migrates an identifiable legacy installation', () => {
  const legacy = `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`;
  const result = applyInstructions(legacy, 'fresh', packageJson.version);
  assert.equal(result.action, 'installed');
  assert.equal(
    result.text,
    `user\n\n<!-- skillshop agents: begin v${packageJson.version} -->\nfresh\n<!-- skillshop agents: end -->\n`
  );
});

test('migrates copies appended across package versions', () => {
  const legacy = [
    'user',
    '',
    legacyAgentsContent,
    '',
    '<!-- skillz agents: AGENTS.md@0.2.0 -->',
    '',
    legacyAgentsContent,
    '',
    '<!-- skillz agents: AGENTS.md@0.3.0 -->',
    ''
  ].join('\n');
  const result = applyInstructions(legacy, 'fresh', packageJson.version);
  assert.equal(result.action, 'installed');
  assert.equal(
    result.text,
    `user\n\n<!-- skillshop agents: begin v${packageJson.version} -->\nfresh\n<!-- skillshop agents: end -->\n`
  );
});

test('migration preserves user content around and between legacy copies', () => {
  const legacy = [
    'user',
    '',
    legacyAgentsContent,
    '',
    '<!-- skillz agents: AGENTS.md@0.2.0 -->',
    '',
    'added between installs',
    '',
    legacyAgentsContent,
    '',
    '<!-- skillz agents: AGENTS.md@0.3.0 -->',
    '',
    'tail'
  ].join('\n');
  const result = applyInstructions(legacy, 'fresh', packageJson.version);
  assert.equal(result.action, 'installed');
  assert.equal(
    result.text,
    `user\n\nadded between installs\n\n<!-- skillshop agents: begin v${packageJson.version} -->\nfresh\n<!-- skillshop agents: end -->\n\ntail`
  );
});

test('edited legacy guidance aborts migration and keeps the file intact', () => {
  const edited = legacyAgentsContent.replace('- Brevity must not hide', '- Edited line');
  throwsAgentsInstructions(
    () => applyInstructions(`user\n\n${edited}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`, 'fresh', packageJson.version),
    /unrecognized legacy skillz agents marker at line 35/
  );
});

test('migration is safe to repeat once the managed block exists', () => {
  const composed = 'fresh';
  const migrated = applyInstructions(
    `user\n\n${legacyAgentsContent}\n\n<!-- skillz agents: AGENTS.md@0.3.0 -->\n`,
    composed,
    packageJson.version
  ).text;
  const rerun = applyInstructions(migrated, composed, packageJson.version);
  assert.equal(rerun.action, 'unchanged');
  assert.equal(rerun.text, migrated);
});
