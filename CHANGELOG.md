# Changelog

## 0.1.0

- Initial release. Rate-limit bars with reset countdowns, today / 7-day /
  all-time local token totals, 7-day chart, and recent sessions.
- Read-only daemon tailing `~/.codex/sessions/*.jsonl`; no hooks, no
  credentials, no CLI subprocess.

## 0.1.1

- Fix: webapp now always connects to the daemon at `127.0.0.1:8791`
  instead of the page host (`8891` gateway), so live data actually loads.
- Fix: store catalog URLs and re-release entry replacement.

## 0.1.2

- Version bump only: fresh catalog entry so store clients pick up the
  0.1.1 build with a size/hash generated from the actual zip.
