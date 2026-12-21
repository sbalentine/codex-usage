# Changelog

## 0.1.0

- Initial release. Rate-limit bars with reset countdowns, today / 7-day /
  all-time local token totals, 7-day chart, and recent sessions.
- Read-only daemon tailing `~/.codex/sessions/*.jsonl`; no hooks, no
  credentials, no CLI subprocess.
