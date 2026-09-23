---
name: shots
description: Translate natural-language screenshot requests into safe `shots` CLI commands, creating and running JSON runners for multi-capture requests.
metadata:
  author: Daniel Fosco
  version: "2026.8.26"
---

# Natural-language screenshot capture

Use this skill when a user asks for screenshots, visual capture variants, responsive states, page collections, or repeatable screenshot batches.

## Interpret the request

Extract the requested:

- targets: explicit URLs, or `app`/`page` entries from the project's metadata;
- capture mode: `full`, `fold`, `big`, `stack`, or `stitch`;
- variants: devices, viewport sizes, browsers, view modes, CSS, macros, waits, and output location;
- naming and overwrite intent.

Preserve the user's requested scope. If a target is ambiguous, inspect the local metadata before inventing a URL. Do not access private pages or execute macros without the user's authorization.

## Choose direct capture or a runner

Use the installed `shots` binary for one capture or a small request that has no repeated combinations:

```sh
shots --url=https://example.com --full
```

Create a JSON runner when the request contains multiple pages, devices, browsers, states, output variants, or any repeated combination. Prefer one runner for the whole batch so the request is auditable and reproducible. Store consumer-owned runners in a project directory such as `shots/runners/<descriptive-name>.json`; never require a repository `src/data` layout.

Runner shape:

```json
{
  "runs": [
    {
      "url": "https://example.com",
      "full": true,
      "device": "desktop",
      "viewMode": "headless"
    },
    {
      "url": "https://example.com",
      "full": true,
      "device": "mobile",
      "viewMode": "headless"
    }
  ]
}
```

Use runner groups when several runs share most properties. Keep each generated run explicit after expansion, and give the runner a descriptive filename. Do not silently overwrite an existing runner; add a new file or update it only when the user asks for that.

## Execute and report

Run direct captures with `shots`. For a checkout of this repository, run a generated batch with:

```sh
npm run shots-run -- --runner=./shots/runners/<descriptive-name>.json
```

Use `--output=PATH` for a one-off destination. Otherwise rely on the configured `.shots/assets/images` and `.shots/assets/videos` roots. Keep paths relative to the consumer project or active configuration directory.

Before executing a batch, validate that every run has a target and that variants are intentional. Afterward report the runner path, command, output root, and any failed runs. Do not claim success without checking the command exit status and generated output.

## Authentication handoff

If the requested screens require authentication and the current Playwright profile is not signed in, stop the headless batch and use a single headful bootstrap run. Tell the user exactly which site is open and ask them to sign in in that window. Do not type, read, or request their credentials.

Use the configured persistent Playwright profile and keep the browser open. If the target is represented in metadata, select it by `--app` and `--page` so the capture engine can resolve the page before launching:

```sh
shots --app=netlify --page=dashboard --full --viewMode=headful --keep
```

For a new site, add a matching metadata page first; a bare `--url` is not a substitute when the local capture configuration requires metadata selection.

After the user confirms that sign-in is complete, close the run through its normal prompt/cleanup path so the persistent browser context is closed cleanly and its session state is saved. Never kill the process or delete the profile. Then run one headless verification capture before starting the full runner. If verification still lands on login, report that authentication did not persist and stop the authenticated batch.

## Safety and operational rules

- Use `shots`, not `node src/index.js`, for consumer-facing captures.
- Treat runner JSON, metadata, CSS, selectors, and macros as executable input.
- Use headless mode by default; use headful mode only when the request needs interactive inspection.
- Keep authenticated profiles and sensitive screenshots outside version control.
- If a batch is large, still create one runner rather than launching many independent shell commands.
