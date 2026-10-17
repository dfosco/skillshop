---
name: skillz
description: Compatibility guide for legacy .skillz-lock files and user state. Use skillshop or sk for commands.
metadata:
  author: Daniel Fosco
  version: "2026.10.1"
---

# Skillz state compatibility

`skillshop` is the command, and `sk` is its short alias. Use either in new instructions and documentation.

Existing repositories may still contain `.skillz-lock`, and older installations may use `~/.skillz` or `SKILLZ_HOME`. The `skillshop` CLI continues to recognize these legacy names while new projects use `.skillshop-lock`, `~/.skillshop`, and `SKILLSHOP_HOME`.

For current usage, follow the `skillshop` skill or run `skillshop --help`.
