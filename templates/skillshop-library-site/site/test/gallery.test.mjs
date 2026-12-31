import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readLibrary, installCommand } from '../src/lib/library.mjs';
import { searchSkills } from '../src/lib/search.mjs';
import { renderSkill } from '../src/lib/markdown.mjs';

test('reads configured paths and YAML metadata; searches full body with ranking', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gallery-'));
  try {
    fs.writeFileSync(path.join(root, 'skillshop-library.json'), JSON.stringify({schemaVersion: 1, skillsDirectory: 'custom'}));
    for (const [name, description, body] of [['alpha', 'Review code', 'A rare needle inside the full body'], ['needle', 'Other task', 'Different content']]) {
      const dir = path.join(root, 'custom', name);
      fs.mkdirSync(dir, {recursive: true});
      fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: >-\n  ${description}\ntags: [workflow]\nmetadata:\n  version: 1.2\n---\n${body}\n`);
    }
    const alias = path.join(root, 'custom', 'shortcut');
    fs.mkdirSync(alias);
    fs.writeFileSync(path.join(alias, 'SKILL.md'), '---\nname: shortcut\ndescription: Local shortcut\nmetadata:\n  skillshop-alias: "alpha"\n---\nPrivate alias contents\n');
    const skills = readLibrary(root);
    assert.deepEqual(skills.map(({ name }) => name), ['alpha', 'needle']);
    assert.deepEqual(searchSkills(skills, 'NEEDLE', '', 'relevance').map(s => s.name), ['needle', 'alpha']);
    assert.deepEqual(searchSkills(skills, 'rare needle', 'workflow').map(s => s.name), ['alpha']);
    assert.equal(searchSkills(skills, 'not found').length, 0);
    assert.equal(skills[0].version, '1.2');
    assert.equal(skills[0].relativePath, 'custom/alpha/SKILL.md');
    fs.writeFileSync(path.join(root, 'skillshop-library.json'), JSON.stringify({schemaVersion: 1, skillsDirectory: '../outside'}));
    assert.throws(() => readLibrary(root), /escapes/);
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('sanitizes authored markdown and uses the correct Skillshop reference', () => {
  const info = {repository: 'alice/skillshop-library', url: 'https://github.com/alice/skillshop-library', branch: 'main'};
  const html = renderSkill({relativePath: 'skills/review/SKILL.md', body: '# Review\n<script>alert(1)</script><a href="javascript:alert(1)" onclick="alert(1)">bad</a>\n\n[reference](references/test.md)'}, info);
  assert.match(html, /<h1>Review<\/h1>/);
  assert.doesNotMatch(html, /script|onclick|javascript:/i);
  assert.match(html, /https:\/\/github.com\/alice\/skillshop-library\/blob\/main\/skills\/review\/references\/test.md/);
  assert.equal(installCommand(info, 'review'), 'skillshop install @alice/review');
  assert.match(installCommand({...info, repository:'alice/other', url:'https://github.com/alice/other'}, 'review'), /git clone.*library init.*install review/);
});
