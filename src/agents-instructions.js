import fs from 'node:fs';
import path from 'node:path';
import { legacyAgentsContent } from './legacy-agents-content.js';

export class AgentsInstructionsError extends Error {}

const blockSuffix = '.block.md';
const referencePattern = /\{\{\s*([^{}]+?)\s*\}\}/g;
const includePattern = /^include\s+(["'])([^"']+)\1$/;
const namedReferencePattern = /^fragments\s*\[\s*(["'])([^"'\[\]]+)\1\s*\]$/;
const aggregateExpression = 'blocks';
const regionBeginPrefix = '<!-- skillshop agents: begin v';
const regionBeginPattern = /^<!-- (?:skillshop|skillz) agents: begin v\S+ -->$/;
const regionEndLine = '<!-- skillshop agents: end -->';
const oldRegionEndLine = '<!-- skillz agents: end -->';
const legacyMarkerPattern = /^<!-- skillz agents: AGENTS\.md@\S+ -->$/;
const projectRegionBeginPrefix = '<!-- skillshop project agents: begin v';
const projectRegionBeginPattern = /^<!-- skillshop project agents: begin v\S+ -->$/;
const projectRegionEndLine = '<!-- skillshop project agents: end -->';
const fragmentsBegin = '<!-- skillshop fragments: begin -->';
const fragmentsEnd = '<!-- skillshop fragments: end -->';

export function discoverBlocks(contentDirectory) {
  if (!fs.existsSync(contentDirectory)) return [];
  return fs
    .readdirSync(contentDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(blockSuffix))
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name,
      content: fs.readFileSync(path.join(contentDirectory, name), 'utf8').trim()
    }));
}

function invalidReference(expression, line) {
  return new AgentsInstructionsError(
    `invalid fragment reference {{ ${expression} }} at line ${line} of the agents base template; ` +
      'use {{ include "name.block.md" }} or {{ blocks }}'
  );
}

export function composeAgentsInstructions(contentDirectory, baseFileName = 'AGENTS.md') {
  const basePath = path.join(contentDirectory, baseFileName);
  if (!fs.existsSync(basePath)) {
    throw new AgentsInstructionsError(`missing agents base template: ${basePath}`);
  }

  const base = fs.readFileSync(basePath, 'utf8');
  const blocks = discoverBlocks(contentDirectory);
  const blocksByName = new Map(blocks.map((block) => [block.name, block.content]));

  const references = [];
  for (const match of base.matchAll(referencePattern)) {
    const expression = match[1];
    const line = base.slice(0, match.index).split('\n').length;
    if (expression === aggregateExpression) {
      references.push({ kind: 'aggregate', start: match.index, end: match.index + match[0].length });
      continue;
    }
    const named = expression.match(includePattern) ?? expression.match(namedReferencePattern);
    if (!named || named[2].includes('/') || named[2].includes('\\')) {
      throw invalidReference(expression, line);
    }
    references.push({ kind: 'named', name: named[2], start: match.index, end: match.index + match[0].length });
  }

  for (const reference of references) {
    if (reference.kind !== 'named' || blocksByName.has(reference.name)) continue;
    if (fs.existsSync(path.join(contentDirectory, reference.name))) {
      throw new AgentsInstructionsError(
        `agents base template references ${reference.name}, which is not a *.block.md fragment`
      );
    }
    throw new AgentsInstructionsError(`agents base template references missing fragment: ${reference.name}`);
  }

  const referencedNames = new Set(
    references.filter((reference) => reference.kind === 'named').map((reference) => reference.name)
  );
  const aggregate = blocks
    .filter((block) => !referencedNames.has(block.name))
    .map((block) => block.content)
    .join('\n\n');

  let content = '';
  let cursor = 0;
  for (const reference of references) {
    content += base.slice(cursor, reference.start);
    content += reference.kind === 'aggregate' ? aggregate : blocksByName.get(reference.name);
    cursor = reference.end;
  }
  content += base.slice(cursor);

  return { content };
}

export function applyProjectInstructions(existing, composed, version) {
  const composedText = composed.trimEnd();
  const region = `${projectRegionBeginPrefix}${version} -->\n${composedText}\n${projectRegionEndLine}`;
  const lines = existing.split('\n');
  const begins = [];
  const ends = [];
  lines.forEach((line, index) => {
    if (projectRegionBeginPattern.test(line)) begins.push(index);
    else if (line === projectRegionEndLine) ends.push(index);
  });

  if (begins.length !== ends.length || begins.length > 1 || (begins.length && begins[0] >= ends[0])) {
    throw new AgentsInstructionsError('project agents markers are malformed');
  }
  if (!begins.length) return { action: 'installed', text: appendRegion(existing, region) };

  const [start] = begins;
  const [end] = ends;
  const installedVersion = lines[start].match(/<!-- skillshop project agents: begin v(\S+) -->/)[1];
  const inner = lines.slice(start + 1, end).join('\n');
  if (installedVersion === version && inner === composedText && lines[end] === projectRegionEndLine) {
    return { action: 'unchanged', text: existing };
  }
  return {
    action: 'refreshed',
    text: [...lines.slice(0, start), ...region.split('\n'), ...lines.slice(end + 1)].join('\n')
  };
}

export function hasProjectInstructions(existing) {
  return existing.split('\n').some((line) => projectRegionBeginPattern.test(line) || line === projectRegionEndLine);
}

function regionText(version, composed) {
  return `${regionBeginPrefix}${version} -->\n${composed}\n${regionEndLine}`;
}

function ambiguous(message) {
  return new AgentsInstructionsError(
    `refusing to update agents instructions: ${message}; fix or remove the affected block manually, then rerun skillshop agents`
  );
}

function appendRegion(existing, region) {
  if (existing === '') return `${region}\n`;
  const separator = existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
  return `${existing}${separator}${region}\n`;
}

function applyManagedRegion(lines, starts, ends, region, composed, version) {
  const [start] = starts;
  const [end] = ends;
  const inner = lines.slice(start + 1, end).join('\n');
  const installedVersion = lines[start].match(/<!-- (?:skillshop|skillz) agents: begin v(\S+) -->/)[1];
  if (installedVersion === version && inner === composed && lines[start].startsWith(regionBeginPrefix) && lines[end] === regionEndLine) {
    return { action: 'unchanged', text: lines.join('\n') };
  }
  const next = [...lines.slice(0, start), ...region.split('\n'), ...lines.slice(end + 1)];
  return { action: 'refreshed', text: next.join('\n') };
}

function legacyChunks(lines, markerIndices) {
  const legacyLines = legacyAgentsContent.split('\n');
  const spans = [];
  for (const markerIndex of markerIndices) {
    const start = markerIndex - 1 - legacyLines.length;
    const owned =
      start >= 0 &&
      lines.slice(start, start + legacyLines.length).join('\n') === legacyAgentsContent &&
      lines[start + legacyLines.length] === '' &&
      (start === 0 || lines[start - 1] === '');
    if (!owned) {
      throw new AgentsInstructionsError(
        `refusing to update agents instructions: unrecognized legacy skillz agents marker at line ${markerIndex + 1} ` +
          '(the installed guidance was edited or does not match the historical skillz content); ' +
          'remove the installed legacy guidance manually, then rerun skillshop agents'
      );
    }
    spans.push([start, markerIndex]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  return spans;
}

function migrateLegacy(lines, markerIndices, region, composed, version) {
  const spans = legacyChunks(lines, markerIndices);
  const insertPoint = '\u0000skillz-region-insert-point\u0000';
  const remainder = [];
  let cursor = 0;
  for (const [start, end] of spans) {
    remainder.push(...lines.slice(cursor, start));
    if (end === spans[spans.length - 1][1]) remainder.push(insertPoint);
    cursor = end + 1;
  }
  remainder.push(...lines.slice(cursor));

  const collapsed = [];
  for (const line of remainder) {
    if (line === '' && line !== insertPoint && collapsed[collapsed.length - 1] === '') continue;
    collapsed.push(line);
  }

  const insertAt = collapsed.indexOf(insertPoint);
  const before = collapsed.slice(0, insertAt);
  const after = collapsed.slice(insertAt + 1);
  let text = before.join('\n');
  if (text !== '' && !text.endsWith('\n\n')) text += text.endsWith('\n') ? '\n' : '\n\n';
  text += `${region}\n`;
  const afterText = after.join('\n');
  if (afterText !== '') text += afterText.startsWith('\n') ? afterText : `\n\n${afterText}`;
  return { action: 'installed', text: text.replace(/\n+$/, '\n') };
}

export function applyInstructions(existing, composed, version) {
  const composedText = composed.trimEnd();
  const region = regionText(version, composedText);
  const lines = existing.split('\n');
  const begins = [];
  const ends = [];
  const legacyMarkers = [];
  lines.forEach((line, index) => {
    if (regionBeginPattern.test(line)) begins.push(index);
    else if (line === regionEndLine || line === oldRegionEndLine) ends.push(index);
    else if (legacyMarkerPattern.test(line)) legacyMarkers.push(index);
  });

  if (begins.length !== ends.length || begins.length > 1) {
    throw ambiguous(
      'the managed agents block markers are malformed (each marker must appear exactly once on its own line)'
    );
  }
  if (legacyMarkers.length && begins.length) {
    throw ambiguous('the file contains both legacy skillz agents markers and a managed agents block');
  }

  if (begins.length) return applyManagedRegion(lines, begins, ends, region, composedText, version);
  if (legacyMarkers.length) return migrateLegacy(lines, legacyMarkers, region, composedText, version);
  return { action: 'installed', text: appendRegion(existing, region) };
}

export function applyLocalFragments(existing, contentDirectory) {
  const blocks = discoverBlocks(contentDirectory);
  const lines = existing.split('\n');
  const begins = lines.flatMap((line, index) => line === fragmentsBegin ? [index] : []);
  const ends = lines.flatMap((line, index) => line === fragmentsEnd ? [index] : []);
  if (begins.length !== ends.length || begins.length > 1 || (begins.length && begins[0] >= ends[0])) {
    throw new AgentsInstructionsError('local fragment markers are malformed');
  }
  if (!blocks.length && !begins.length) return { action: 'unchanged', text: existing };
  const region = blocks.length
    ? `${fragmentsBegin}\n${blocks.map((block) => block.content).join('\n\n')}\n${fragmentsEnd}`
    : '';
  if (!begins.length) return { action: 'installed', text: appendRegion(existing, region) };
  const current = lines.slice(begins[0], ends[0] + 1).join('\n');
  if (current === region) return { action: 'unchanged', text: existing };
  const before = lines.slice(0, begins[0]);
  const after = lines.slice(ends[0] + 1);
  return { action: 'refreshed', text: [...before, ...(region ? region.split('\n') : []), ...after].join('\n') };
}
