---
name: flare
description: Runs the current app's local web server and exposes it with a Cloudflare Quick Tunnel using the `cloudflared` CLI. Use when the user invokes `/flare`, says "flare it", "flare this app", "tunnel it", or asks for a temporary public URL to the local app.
metadata:
  author: Daniel Fosco
  version: "2026.8.31"
---

# Flare

> Triggered by: `/flare`, "flare it", "flare this", "flare the app", "tunnel it", "give me a public URL"

Start or reuse the current application's local web server, then expose it through a temporary `trycloudflare.com` URL with `cloudflared`.

## 1. Identify the app server

Inspect repository guidance, package scripts, lockfiles, workspace configuration, and framework configuration before running anything. Use the app and command implied by the user's current directory and request.

- Prefer a documented development command such as `npm run dev`, `pnpm dev`, `yarn dev`, or the repository's equivalent.
- In a monorepo, run the command from the relevant app directory or use its documented workspace filter. Do not expose an arbitrary sibling app.
- Reuse an already-running server only when its process, port, and response clearly belong to the requested app.
- Do not install dependencies, choose between several plausible apps, or invent a server command without asking one short question.
- Bind only to loopback when the framework supports it. A Cloudflare tunnel does not require the server to listen on `0.0.0.0`.

Determine the local URL from configuration or startup output. Do not assume a framework's default port if the app selected another available port.

## 2. Check prerequisites and exposure risk

Verify that `cloudflared` is available:

```sh
cloudflared --version
```

If it is missing, report that clearly and ask before installing system software. Use the platform's official Cloudflare package or installation instructions; do not substitute an unrelated npm wrapper.

The user's flare request authorizes creating a temporary public tunnel, but not exposing obviously sensitive data. Before tunneling, stop for confirmation if the app is an admin surface, bypasses authentication in development, contains customer data, or grants destructive capabilities. Never print or place secrets in the public URL, command arguments, or logs.

## 3. Start and verify the server

If no suitable server is already running, create a temporary run directory and start the repository-native command as a detached process. Keep logs and the process ID so the user can diagnose and stop it later.

Example shape, adapted to the actual command rather than copied blindly:

```sh
run_dir="$(mktemp -d "${TMPDIR:-/tmp}/flare.XXXXXX")"
nohup npm run dev >"$run_dir/server.log" 2>&1 &
printf '%s\n' "$!" >"$run_dir/server.pid"
```

Read the startup log until the actual local URL is known. Verify that URL with `curl` or an equivalent HTTP request before starting the tunnel. A redirect or expected authentication response can be healthy; connection failures and server errors are not. If startup fails, inspect the server log, fix only issues within the user's requested scope, and do not launch a tunnel to a dead port.

When reusing an existing server, still create a run directory for the tunnel metadata, but do not claim ownership of or stop that server during cleanup.

## 4. Start the Quick Tunnel

Start `cloudflared` detached against the verified loopback URL:

```sh
nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:PORT" >"$run_dir/cloudflared.log" 2>&1 &
printf '%s\n' "$!" >"$run_dir/cloudflared.pid"
```

Use the app's actual scheme, host, and port in place of the example. This is a Quick Tunnel; do not create DNS records, log into a Cloudflare account, or configure a named tunnel unless the user explicitly asks for a persistent tunnel.

Quick Tunnels are incompatible with a default `config.yaml` in the user's `.cloudflared` directory. If one exists, leave it untouched, create an empty YAML file inside `run_dir`, and pass it explicitly with `--config "$run_dir/quick-tunnel.yml"`. Verify `--config` support in `cloudflared tunnel --help` before doing so. Never rename, edit, or replace the user's named-tunnel configuration.

Watch `cloudflared.log` for the generated `https://*.trycloudflare.com` URL and for early process failure. Allow startup time, but use a bounded wait rather than leaving a foreground command blocked indefinitely.

Request the public URL once to verify that it reaches the app. If verification fails, inspect both logs and stop processes started by this run rather than reporting a broken URL.

## 5. Report and manage lifecycle

On success, report:

- the public `https://*.trycloudflare.com` URL;
- the local app URL and server command;
- whether the server was started or reused;
- the temporary run directory containing logs and PID files;
- that the URL is for development only, has no uptime guarantee, does not support Server-Sent Events, and remains available only while `cloudflared` is running;
- an exact cleanup command for processes this run started.

Use graceful process termination for cleanup. For a server started by this run, the cleanup shape is:

```sh
kill "$(cat "$run_dir/cloudflared.pid")" "$(cat "$run_dir/server.pid")"
```

If the server was reused, omit its PID and stop only `cloudflared`. Do not use broad commands such as `pkill cloudflared`, because they can terminate unrelated tunnels. Do not delete the run directory until its processes have stopped; retain failed-run logs long enough to report the cause.

## Failure rules

- Do not report a public URL unless both the local and tunneled HTTP checks succeed.
- If either detached process exits early, report the relevant log output and clean up the other process if this run started it.
- Never silently switch to a production server, deploy the app, expose a different port, or weaken application authentication to make the tunnel work.
- Treat the random hostname as public. Quick Tunnels provide transport, not application authorization.
