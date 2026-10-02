---
name: skillz
description: Compatibility guide for the legacy skillz command and .skillz-lock files. Use skillshop for new skill management instructions.
metadata:
  author: Daniel Fosco
  version: "2026.10.1"
---

# Skillz compatibility alias

`skillz` remains a supported command alias for `skillshop`. Use `skillshop` in new instructions and documentation.

Existing repositories may still contain `.skillz-lock`, and older installations may use `~/.skillz` or `SKILLZ_HOME`. The `skillshop` CLI continues to recognize these legacy names while new projects use `.skillshop-lock`, `~/.skillshop`, and `SKILLSHOP_HOME`.

For current usage, follow the `skillshop` skill or run `skillshop --help`.
