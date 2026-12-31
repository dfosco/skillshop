export function isAliasManifest(contents) {
  const frontMatter = contents.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  return /^ {2}skillshop-alias: "[A-Za-z0-9][A-Za-z0-9._-]*"\r?$/m.test(frontMatter ?? '');
}

export function renderAliasManifest(name, target) {
  return `---
name: ${JSON.stringify(name)}
description: ${JSON.stringify(`Use when asked to run ${name}, a shortcut for the ${target} skill.`)}
metadata:
  skillshop-alias: ${JSON.stringify(target)}
---

Find the installed \`${target}\` skill. Read its \`SKILL.md\` and follow its instructions for the original request, including any arguments passed to \`${name}\`. Resolve relative paths from the \`${target}\` skill directory.

If the \`${target}\` skill is unavailable, report that it needs to be installed for this agent and stop.
`;
}
