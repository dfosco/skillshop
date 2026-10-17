#!/usr/bin/env node

/**
 * scan-repo.mjs — Deterministic repository scanner for the shadow-clone skill.
 *
 * Produces a structured Markdown report of a local repository including:
 *   - File tree (respecting .gitignore via `git ls-files`)
 *   - Per-extension statistics (file count, lines of code)
 *   - Key/manifest files detected
 *   - Dependency summaries extracted from manifest files
 *   - Entry-point candidates
 *
 * Usage:
 *   node scan-repo.mjs <directory> [--focus <glob>] [--max-depth <n>] [--json]
 *
 * Outputs Markdown to stdout (or JSON with --json).
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
function flag(name) {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  return args.splice(i, 2)[1];
}
function bool(name) {
  const i = args.indexOf(name);
  if (i === -1) return false;
  args.splice(i, 1);
  return true;
}

const jsonOutput = bool("--json");
const focusGlob = flag("--focus");
const maxDepth = Number(flag("--max-depth")) || Infinity;
const targetDir = path.resolve(args[0] || ".");

if (!fs.existsSync(targetDir)) {
  console.error(`Error: directory does not exist: ${targetDir}`);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// File listing — prefer git ls-files, fallback to recursive readdir
// ---------------------------------------------------------------------------

function listFilesGit(dir) {
  try {
    const out = execSync("git ls-files --cached --others --exclude-standard", {
      cwd: dir,
      encoding: "utf-8",
      maxBuffer: 50 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return out
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

function listFilesFallback(dir, prefix = "") {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "vendor" || entry.name === "__pycache__" || entry.name === "target" || entry.name === "dist" || entry.name === "build") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...listFilesFallback(path.join(dir, entry.name), rel));
    } else {
      results.push(rel);
    }
  }
  return results;
}

let allFiles = listFilesGit(targetDir) ?? listFilesFallback(targetDir);

// Apply focus filter
if (focusGlob) {
  const pattern = new RegExp(
    "^" +
      focusGlob
        .replace(/\./g, "\\.")
        .replace(/\*\*/g, "⚡")
        .replace(/\*/g, "[^/]*")
        .replace(/⚡/g, ".*") +
      "$"
  );
  allFiles = allFiles.filter((f) => pattern.test(f));
}

// Apply max-depth filter
if (maxDepth < Infinity) {
  allFiles = allFiles.filter((f) => f.split("/").length <= maxDepth);
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

const MANIFEST_FILES = new Set([
  "package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml",
  "Cargo.toml", "Cargo.lock",
  "go.mod", "go.sum",
  "requirements.txt", "setup.py", "setup.cfg", "pyproject.toml", "Pipfile",
  "Gemfile", "Gemfile.lock",
  "composer.json",
  "build.gradle", "build.gradle.kts", "pom.xml",
  "Makefile", "CMakeLists.txt",
  "Dockerfile", "docker-compose.yml", "docker-compose.yaml",
  ".env.example",
  "tsconfig.json", "jsconfig.json",
  "vite.config.js", "vite.config.ts", "webpack.config.js", "rollup.config.js",
  "next.config.js", "next.config.mjs", "nuxt.config.ts",
  "tailwind.config.js", "tailwind.config.ts", "postcss.config.js",
  ".eslintrc.js", ".eslintrc.json", "eslint.config.js",
  ".prettierrc", ".prettierrc.json",
]);

const ENTRY_PATTERNS = [
  /^src\/(main|index|app|entry)\.\w+$/,
  /^(main|index|app)\.\w+$/,
  /^cmd\/[^/]+\/main\.go$/,
  /^lib\.rs$/,
  /^src\/lib\.rs$/,
  /^src\/main\.rs$/,
];

const extStats = {};   // ext -> { count, lines }
const manifests = [];  // relative paths
const entryPoints = [];
const dirSet = new Set();

for (const rel of allFiles) {
  const ext = path.extname(rel) || "(none)";
  if (!extStats[ext]) extStats[ext] = { count: 0, lines: 0 };
  extStats[ext].count++;

  // Count lines for source-like files (skip binaries / large blobs)
  const abs = path.join(targetDir, rel);
  try {
    const stat = fs.statSync(abs);
    if (stat.size < 512_000) {
      const content = fs.readFileSync(abs, "utf-8");
      extStats[ext].lines += content.split("\n").length;
    }
  } catch { /* skip unreadable */ }

  // Track directories
  const parts = rel.split("/");
  for (let i = 1; i < parts.length; i++) {
    dirSet.add(parts.slice(0, i).join("/"));
  }

  // Manifests
  const basename = path.basename(rel);
  if (MANIFEST_FILES.has(basename) || basename === "README.md" || basename === "README.rst") {
    manifests.push(rel);
  }

  // Entry points
  if (ENTRY_PATTERNS.some((p) => p.test(rel))) {
    entryPoints.push(rel);
  }
}

// ---------------------------------------------------------------------------
// Dependency extraction from key manifests
// ---------------------------------------------------------------------------

function extractDeps(relPath) {
  const abs = path.join(targetDir, relPath);
  const basename = path.basename(relPath);
  try {
    const raw = fs.readFileSync(abs, "utf-8");
    if (basename === "package.json") {
      const pkg = JSON.parse(raw);
      return {
        type: "npm",
        name: pkg.name,
        deps: Object.keys(pkg.dependencies || {}),
        devDeps: Object.keys(pkg.devDependencies || {}),
        scripts: Object.keys(pkg.scripts || {}),
      };
    }
    if (basename === "go.mod") {
      const modLine = raw.match(/^module\s+(.+)$/m);
      const requires = [...raw.matchAll(/^\t(.+?)\s/gm)].map((m) => m[1]);
      return { type: "go", module: modLine?.[1], deps: requires };
    }
    if (basename === "requirements.txt") {
      const deps = raw.split("\n").map((l) => l.trim().split(/[>=<!\s]/)[0]).filter(Boolean);
      return { type: "python-requirements", deps };
    }
    if (basename === "pyproject.toml") {
      const nameLine = raw.match(/^name\s*=\s*"(.+?)"/m);
      return { type: "python-pyproject", name: nameLine?.[1], raw_snippet: raw.slice(0, 500) };
    }
    if (basename === "Cargo.toml") {
      const nameLine = raw.match(/^name\s*=\s*"(.+?)"/m);
      const depsSection = raw.match(/\[dependencies\]([\s\S]*?)(\[|$)/);
      const deps = depsSection
        ? [...depsSection[1].matchAll(/^(\w[\w-]*)/gm)].map((m) => m[1])
        : [];
      return { type: "cargo", name: nameLine?.[1], deps };
    }
    if (basename === "Gemfile") {
      const gems = [...raw.matchAll(/gem\s+['"](.+?)['"]/g)].map((m) => m[1]);
      return { type: "ruby", deps: gems };
    }
  } catch { /* skip */ }
  return null;
}

const depSummaries = {};
for (const m of manifests) {
  const info = extractDeps(m);
  if (info) depSummaries[m] = info;
}

// ---------------------------------------------------------------------------
// Build file tree (compact)
// ---------------------------------------------------------------------------

function buildTree(files, maxItems = 500) {
  const truncated = files.length > maxItems;
  const subset = truncated ? files.slice(0, maxItems) : files;
  const lines = [];
  const dirs = new Map(); // dir -> files[]

  for (const f of subset) {
    const dir = path.dirname(f);
    if (!dirs.has(dir)) dirs.set(dir, []);
    dirs.get(dir).push(path.basename(f));
  }

  const sortedDirs = [...dirs.keys()].sort();
  for (const dir of sortedDirs) {
    if (dir !== ".") lines.push(`${dir}/`);
    for (const file of dirs.get(dir).sort()) {
      lines.push(dir === "." ? `  ${file}` : `  ${dir}/${file}`);
    }
  }

  if (truncated) lines.push(`  ... and ${files.length - maxItems} more files`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

const report = {
  target: targetDir,
  totalFiles: allFiles.length,
  totalDirs: dirSet.size,
  extensions: Object.entries(extStats)
    .sort((a, b) => b[1].count - a[1].count)
    .map(([ext, s]) => ({ ext, ...s })),
  manifests,
  entryPoints,
  depSummaries,
  tree: buildTree(allFiles),
};

if (jsonOutput) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const lines = [];
  lines.push(`# Repository Scan: ${path.basename(targetDir)}`);
  lines.push("");
  lines.push(`**Path:** \`${targetDir}\``);
  lines.push(`**Files:** ${report.totalFiles} | **Directories:** ${report.totalDirs}`);
  lines.push("");

  // Extension stats
  lines.push("## File Statistics");
  lines.push("");
  lines.push("| Extension | Files | Lines |");
  lines.push("|-----------|------:|------:|");
  for (const { ext, count, lines: loc } of report.extensions) {
    lines.push(`| ${ext} | ${count} | ${loc.toLocaleString()} |`);
  }
  lines.push("");

  // Key files
  lines.push("## Key / Manifest Files");
  lines.push("");
  for (const m of manifests) lines.push(`- \`${m}\``);
  lines.push("");

  // Entry points
  if (entryPoints.length) {
    lines.push("## Detected Entry Points");
    lines.push("");
    for (const e of entryPoints) lines.push(`- \`${e}\``);
    lines.push("");
  }

  // Dependencies
  if (Object.keys(depSummaries).length) {
    lines.push("## Dependency Summary");
    lines.push("");
    for (const [file, info] of Object.entries(depSummaries)) {
      lines.push(`### \`${file}\` (${info.type})`);
      if (info.name) lines.push(`**Name:** ${info.name}`);
      if (info.module) lines.push(`**Module:** ${info.module}`);
      if (info.deps?.length) {
        lines.push(`**Dependencies (${info.deps.length}):** ${info.deps.join(", ")}`);
      }
      if (info.devDeps?.length) {
        lines.push(`**Dev Dependencies (${info.devDeps.length}):** ${info.devDeps.join(", ")}`);
      }
      if (info.scripts?.length) {
        lines.push(`**Scripts:** ${info.scripts.join(", ")}`);
      }
      if (info.raw_snippet) {
        lines.push("```toml");
        lines.push(info.raw_snippet);
        lines.push("```");
      }
      lines.push("");
    }
  }

  // File tree
  lines.push("## File Tree");
  lines.push("");
  lines.push("```");
  lines.push(report.tree);
  lines.push("```");

  console.log(lines.join("\n"));
}
