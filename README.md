# Codex Usage for bridgething

Turn a Spotify Car Thing into a desk monitor for Codex: live rate-limit
bars (5-hour / weekly, with reset countdowns), local token totals for
today, the last 7 days and all time, a 7-day chart, and recent sessions —
read **only** from the rollout files Codex already writes to
`~/.codex/sessions/`. No hooks, no CLI subprocess, no credentials, no
writes to Codex data.

Modelled on [jstgnkl/bridgething-claude](https://github.com/jstgnkl/bridgething-claude)
(same host-daemon + webapp + SSH-tunnel shape), but usage-only and
read-only. A separate [Codex Pulse](https://github.com/Paperclippings/codex-pulse)
app also exists for chats/alerts; this one is the usage dashboard.

## How it works

- **Daemon** (`daemon/`, Node ≥18, one dependency: `ws`) incrementally
  tails every `rollout-*.jsonl` under `~/.codex/sessions/`. It takes
  rate limits from `token_count` events and token totals from deltas of
  the monotonic `total_token_usage` counter. It serves HTTP
  (`/api/usage`, `/status`, the webapp) and WS (`/ws`) on `127.0.0.1:8791`.
- **Webapp** (`webpage/`, vanilla Vite) renders fullscreen 800×480,
  updates live over WS, and shows a demo with `?demo=1`.
- **Tunnel** (`scripts/tunnel.sh` / `scripts/tunnel.ps1`): a reverse SSH
  tunnel puts the daemon at `127.0.0.1:8791` on the device, so the kiosk
  browser reaches it directly without exposing the daemon to the network.

## Install (personal use)

Works on **macOS, Windows, and Linux**. You need a Car Thing running
bridgething, Node ≥18, and Codex used at least once (so
`~/.codex/sessions/` exists). On Windows, also enable the OpenSSH client
(Settings → Apps → Optional features) and set up passwordless root SSH
to the device.

```sh
git clone <this repo> && cd codex-usage
npm run smoke        # boots the daemon against your real ~/.codex
npm install          # installs deps, builds the webapp, registers the
                     # daemon + tunnel service (LaunchAgents / Scheduled
                     # Tasks / systemd --user) — no admin rights needed
npm run share        # builds and writes codex-usage-v0.1.0.zip
```

Then in **BridgeThing Desktop → Store → Install a local bundle**, pick the
zip. The service starts the daemon and the tunnel at login; usage appears
within a poll or two. Undo with `npm run uninstall`. Preview the install
without changing anything: `node scripts/install.mjs --dry-run`.

Dev preview without a device: `npm run dev` (webapp) with
`VITE_DAEMON_URL=ws://127.0.0.1:8791/ws`, or add `?demo=1`.

## Publish to the bridgething store

```sh
cp codex-usage-v0.1.0.zip docs/ && cp webpage/public/icon.svg docs/
node scripts/release.mjs --url-base https://<you>.github.io/codex-usage
```

That regenerates `docs/catalog.v1.json` with the zip's SHA-256 and size.
Enable GitHub Pages on `docs/` (branch `main`, folder `/docs`). Because
Pages serves that folder's contents at the site root, the catalog URL is
`<url-base>/catalog.v1.json` — no `/docs/` in the path. Add it as a
source in BridgeThing Desktop. The zip is committed so downloads are
plain static files.

## Data notes

- Rate limits come from the newest `token_count` event; if Codex has not
  run, the screen says so instead of inventing numbers.
- Token totals are *local* usage from rollout files, not a billing
  figure. The first snapshot of each file is a baseline (not counted), so
  a fresh daemon restart briefly understates totals until the next
  `token_count` arrives — deltas resume from there.
- `token_usage_record.usage` / `turn_token_usage` are per-response /
  per-turn snapshots and are deliberately **not** summed; only
  `token_count.info.total_token_usage` is session-cumulative.

## Development

```sh
npm test    # daemon unit tests (synthetic rollout fixtures)
npm run smoke
```

## License

MIT.
