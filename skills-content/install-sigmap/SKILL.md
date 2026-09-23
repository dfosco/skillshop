---
name: install-sigmap
description: Installs and configures SigMap for a repository, including OpenCode MCP wiring, local indexing, generated context, Git ignores, and quiet-by-default agent guidance. Use when setting up SigMap, repository grounding, or SigMap context.
metadata:
  author: Daniel Fosco
  version: "2026.9.8"
---

# Install SigMap

Set up SigMap in the current Git repository. SigMap is a local indexing and
grounding tool; it must not become unsolicited conversation content.

## Procedure

Run these commands from the repository root:

```bash
npm install --global sigmap
sigmap mcp install opencode --global
sigmap
```

The OpenCode installer may write a legacy `~/.config/opencode/config.json`
entry. OpenCode 1.18+ reads `~/.config/opencode/opencode.json`; ensure that
file preserves its existing fields and contains this valid MCP entry:

```json
{
  "mcp": {
    "sigmap": {
      "type": "local",
      "command": ["/absolute/path/to/sigmap", "--mcp"],
      "enabled": true
    }
  }
}
```

Use the resolved `sigmap` executable path rather than an ephemeral `npx`
cache path. Preserve any existing MCP servers and provider settings.

## Repository files

SigMap's local index belongs in `.context/` and its generated context must not
be committed. Add these root-anchored entries to `.gitignore`, preserving
existing rules and avoiding duplicates:

```gitignore
# SigMap — local index, generated context, and configuration.
/.context/
/.contextignore
/.repomixignore
/gen-context.config.json
/.github/copilot-instructions.md
/.github/openai-context.md
/.github/gemini-context.md
/.github/context-*.md
```

If a generated context file is already tracked, remove it from the index with
`git rm --cached` while keeping the local file. Do not remove source files or
hand-authored instructions.

## Quiet-by-default instruction

Ensure `.github/copilot-instructions.md` contains this instruction before the
generated SigMap section. Add it only once, and preserve it across future
regeneration:

```md
## SigMap usage

Do not mention SigMap, its index, context, MCP tools, or SigMap workflow in
normal daily responses. Use it silently when useful. Only output SigMap
details when the user actively runs a `sigmap` command or directly refers to
SigMap.
```

If the file is regenerated, reinsert the instruction before the
`## Auto-generated signatures` marker if needed. This instruction applies to
agent output, not to command output when a user explicitly runs SigMap.

## Validation

Run:

```bash
sigmap --version
opencode mcp list
sigmap doctor --json
git check-ignore -v .context/sig-index.json .github/copilot-instructions.md
```

The MCP server must report `connected`. `sigmap doctor` may warn about index
coverage or freshness; report those warnings rather than claiming a clean
index. Tell the user to restart OpenCode after changing its configuration.
