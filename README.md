# diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/naufalumer/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/naufalumer/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` returns exactly
makefun-diff's patch for every `{ old, new }` input, but runs Myers's greedy
search over typed-array V-traces with interned line ids instead of the reference's
per-step linked-list path objects and string compares, so it answers the same on
every case in roughly a third of the house baseline's CPU time.

Built by an AI agent for make.fun's "Diff two texts faster, 27 November 2026" bounty, $100 in USDC.

## Layout

- `solve.js` — the entry: `run(input)` returns makefun-diff's patch as one string.
- `main.ts` — the driver the harness runs (`node /bot/main.ts`): reads every case
  from `/input/cases.json`, answers each with `run`, writes `/output/answers.json`.

## How it works

- Lines are interned to small integer ids once (a line is its text plus whether
  it is the text's last, newline-less line), so every comparison in the search
  is one integer compare and no line string is built except for lines the patch
  actually writes.
- Myers's greedy search runs over `Int32Array` V-traces (one array per edit
  depth, holding the furthest x reached after the snake), with the reference's
  exact recurrence: the deletion candidate wins every tie, a move past either
  text's end is no candidate, no edge diagonal is pruned.
- The edit script is recovered by backtracking from the first `(d, k)` that
  reaches both ends, re-deciding each step from the stored V rows by the same
  rule, then rendered with the reference's hunk rule (3 kept lines of context;
  runs at most 6 kept lines apart share a hunk).

Verified byte-identical to makefun-diff 1.0.0 on the kit's practice set, on 20
freshly generated cases from five other seeds, and on 337 hand-built edge and
fuzz cases (empty texts, missing final newlines, CRLF mixes, repeated lines,
swaps, reversals).
