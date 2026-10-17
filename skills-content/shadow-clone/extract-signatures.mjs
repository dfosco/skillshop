#!/usr/bin/env node

/**
 * extract-signatures.mjs — Extracts exported symbols and structural signatures
 * from source files to help shadow-clone understand the public API surface
 * without reading every line.
 *
 * Supports: JavaScript/TypeScript, Python, Go, Rust, Ruby (basic heuristics).
 *
 * Usage:
 *   node extract-signatures.mjs <file-or-directory> [--ext .ts,.tsx,.js]
 *
 * Outputs Markdown to stdout with extracted signatures grouped by file.
 */

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const args = process.argv.slice(2);

function flag(name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  return args.splice(i, 2)[1];
}

const extFilter = flag("--ext")?.split(",") ?? null;
const target = path.resolve(args[0] || ".");

// ---------------------------------------------------------------------------
// File collection
// ---------------------------------------------------------------------------

function collectFiles(dir) {
  try {
    const out = execSync("git ls-files --cached --others --exclude-standard", {
      cwd: dir, encoding: "utf-8", maxBuffer: 50 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return out.split("\n").map(l => l.trim()).filter(Boolean).map(f => path.join(dir, f));
  } catch {
    return walkDir(dir);
  }
}

function walkDir(dir) {
  const skip = new Set(["node_modules", "vendor", "__pycache__", "target", "dist", "build", ".git"]);
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".") continue;
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...walkDir(full));
    else results.push(full);
  }
  return results;
}

// ---------------------------------------------------------------------------
// Signature extractors
// ---------------------------------------------------------------------------

const extractors = {
  // JS / TS
  ".js": extractJS, ".jsx": extractJS, ".ts": extractJS, ".tsx": extractJS, ".mjs": extractJS,
  // Python
  ".py": extractPython,
  // Go
  ".go": extractGo,
  // Rust
  ".rs": extractRust,
  // Ruby
  ".rb": extractRuby,
};

function extractJS(content) {
  const sigs = [];
  const patterns = [
    // export function / export default function
    /^export\s+(default\s+)?(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)/gm,
    // export const/let/var
    /^export\s+(?:const|let|var)\s+(\w+)\s*(?::\s*([^=]+?))?\s*=/gm,
    // export class / export default class
    /^export\s+(default\s+)?class\s+(\w+)/gm,
    // export interface / export type (TS)
    /^export\s+(?:interface|type)\s+(\w+)/gm,
    // module.exports
    /^module\.exports\s*=\s*(\{[\s\S]*?\}|[\w.]+)/gm,
    // Named exports block: export { ... }
    /^export\s+\{([^}]+)\}/gm,
  ];
  for (const p of patterns) {
    for (const m of content.matchAll(p)) {
      sigs.push(m[0].trim().slice(0, 200));
    }
  }
  // React components: const X = (props) => / function X(
  for (const m of content.matchAll(/^(?:export\s+)?(?:const|function)\s+([A-Z]\w+)\s*(?:=\s*(?:\([^)]*\)|[^=])\s*=>|[\s(])/gm)) {
    const line = m[0].trim().slice(0, 200);
    if (!sigs.includes(line)) sigs.push(line);
  }
  return sigs;
}

function extractPython(content) {
  const sigs = [];
  for (const m of content.matchAll(/^(?:class|def|async\s+def)\s+\w+[^:]*:/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  // Top-level assignments that look like exports
  for (const m of content.matchAll(/^[A-Z_][A-Z_0-9]*\s*=\s*.+/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  return sigs;
}

function extractGo(content) {
  const sigs = [];
  // Exported functions/methods (start with uppercase)
  for (const m of content.matchAll(/^func\s+(?:\([^)]+\)\s+)?([A-Z]\w*)\s*\([^)]*\)[^{]*/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  // Exported types
  for (const m of content.matchAll(/^type\s+([A-Z]\w*)\s+(?:struct|interface)\s*\{/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  return sigs;
}

function extractRust(content) {
  const sigs = [];
  for (const m of content.matchAll(/^pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|static|mod)\s+\w+[^{;]*/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  return sigs;
}

function extractRuby(content) {
  const sigs = [];
  for (const m of content.matchAll(/^\s*(?:class|module|def)\s+\S+/gm)) {
    sigs.push(m[0].trim().slice(0, 200));
  }
  return sigs;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const stat = fs.statSync(target);
let files;
if (stat.isDirectory()) {
  files = collectFiles(target);
} else {
  files = [target];
}

// Filter by extension
if (extFilter) {
  files = files.filter(f => extFilter.includes(path.extname(f)));
} else {
  files = files.filter(f => extractors[path.extname(f)]);
}

// Sort for deterministic output
files.sort();

const output = [];
output.push("# Extracted Signatures");
output.push("");

let totalSigs = 0;

for (const file of files) {
  const ext = path.extname(file);
  const extractor = extractors[ext];
  if (!extractor) continue;

  try {
    const stat = fs.statSync(file);
    if (stat.size > 512_000) continue; // skip large files

    const content = fs.readFileSync(file, "utf-8");
    const sigs = extractor(content);
    if (sigs.length === 0) continue;

    totalSigs += sigs.length;
    const rel = path.relative(target, file) || path.basename(file);
    output.push(`## \`${rel}\``);
    output.push("");
    for (const sig of sigs) {
      output.push(`- \`${sig}\``);
    }
    output.push("");
  } catch { /* skip unreadable files */ }
}

output.push(`---`);
output.push(`**Total:** ${totalSigs} signatures across ${files.length} files`);

console.log(output.join("\n"));
