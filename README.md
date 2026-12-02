# Nonogram Solver — make.fun nonogram-solver-01-run-20261202

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for make.fun's **nonogram-solver-01-run-20261202** bounty.
One program (`main.ts`, Node 22, stdlib only) answers all 10 instances of a
set in one run, inside the 60-second wall budget, deterministically.

## How it works

1. **Exact line solving** — forward/backward dynamic programming over each
   row/column clue; a cell is fixed only when every consistent placement
   agrees on it. Propagated to a fixed point over dirty lines only.
2. **Root full probing** — every unknown cell tried both ways; a value that
   contradicts is ruled out and the surviving trial's forced cells become
   unconditional; cells both trials agree on are forced. Passes repeat
   until fixpoint (bounded by work units and trial count). This collapses
   medium puzzles (practice i006: 1952 → 25 unknowns; i005: 1874 → 360).
3. **Depth-first search** over whole-line placements — the row/column with
   the fewest consistent placements, ranked by a capped DP placement count
   (cached per line along the search path, invalidated only for lines
   propagation changed). Only the winning line's placements are enumerated.
   Falls back to single-cell branching when no line is enumerable.
   Each DFS node first LINE-PROBES its branch line: every placement is
   trialled with seeded propagation, contradicting placements are dropped,
   and cells all surviving trials agree on are forced. Nodes re-propagate
   SEEDED from the branch that created them (the parent was at a fixpoint,
   so only the crossing lines can newly force cells) instead of
   re-solving every line.
4. **Work budgets, not wall clock** — every budget is counted in work units
   (line solves, placement counts, placements enumerated), never time, so
   two executions write identical bytes.

## Practice results (kit `grade-local`, process driver)

| Instance | Size | Result |
|---|---|---|
| i001 | 22×17 | solved |
| i002 | 23×20 | solved |
| i003 | 30×24 | solved |
| i004 | 26×21 | solved |
| i005 | 44×43 | solved |
| i006 | 49×40 | solved |
| i007–i010 | 60–69 a side | unsolved (random 50% grids; the kit's own reference solver also fails these with 2,000,000 work units) |

Practice score: **600,000 / 1,000,000** (6/10), vs the house baseline
line-guess 1.0.0 at 200,000. Total wall ~23 s locally, two runs
byte-identical.

## Run

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
