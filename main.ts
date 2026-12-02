// Nonogram solver for nonogram-solver-01-run-20261202.
//
// Strategy (written from scratch for this entry):
//   1. Exact line solving by forward/backward dynamic programming over each
//      row/column clue: a cell is fixed when every placement consistent with
//      the clue and the cells already known agrees on it. Scratch buffers
//      are reused (boundary slots zeroed every call: a stale slot once
//      silently broke propagation).
//   2. Propagation to a fixed point over dirty rows/columns only.
//   3. Root full probing: every unknown cell tried both ways, forced cells
//      and agreed cells kept, passes repeated until fixpoint (bounded by
//      work units and trial count). This collapses medium puzzles
//      (practice i006: 1952 -> 25 unknowns; i005: 1874 -> 360).
//   4. Depth-first search branching on a whole line: the row/column with
//      the fewest consistent placements, ranked by a capped DP placement
//      count (cached per line along the search path, invalidated only for
//      lines propagation changed); only the winning line's placements are
//      enumerated, in fixed order, propagate, recurse. When no line is
//      enumerable (counts above the cap), branch on one cell of the most
//      constrained line. Each DFS node re-propagates SEEDED from the branch
//      that created it (parent was at a fixpoint, so only the crossing
//      lines can newly force cells) instead of re-solving every line.
//      Before branching, the node LINE-PROBES the branch line: every
//      placement is trialled with seeded propagation, contradicting ones
//      are dropped, cells all survivors agree on are forced (round-2 fix,
//      Dec 2026: plain DFS needs >23,830 nodes on probe-dead 41x41).
//   5. All budgets are counted in work units (line solves, placement
//      counts, placements enumerated), never wall-clock time, so two
//      executions write identical bytes. Node 22, stdlib only, no network,
//      no clock reads. Per-puzzle work budgets are sized by puzzle size;
//      the largest tier gets a probe-sized budget only (the kit's own
//      reference solver fails those with 2,000,000 work units).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- puzzle
function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const parts = lines[0].trim().split(/\s+/);
  const width = Number(parts[0]);
  const height = Number(parts[1]);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = [];
  const cols = [];
  for (let y = 0; y < height; y++) rows.push(clue(lines[1 + y] ?? '0'));
  for (let x = 0; x < width; x++) cols.push(clue(lines[1 + height + x] ?? '0'));
  return { width, height, rows, cols };
}

// ------------------------------------------------------- exact line solve
// Solve one line exactly. `line` holds UNKNOWN/FILLED/EMPTY per cell, `clue`
// the block lengths. Writes the forced value of every cell into `out`
// (UNKNOWN where both values stay possible). Returns false on contradiction.
// Scratch buffers reused by every solveLine call (single-threaded, never
// re-entered): avoids allocating several arrays per line solve.
const SL_MAX = 128;
const slEmptyBefore = new Int32Array(SL_MAX + 1);
const slFilledBefore = new Int32Array(SL_MAX + 1);
const slFwd = new Uint8Array((SL_MAX + 1) * (SL_MAX + 1));
const slBwd = new Uint8Array((SL_MAX + 1) * (SL_MAX + 2));
const slFillMark = new Int32Array(SL_MAX + 1);

function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  // Prefix counts of EMPTY / FILLED cells, for O(1) interval checks.
  for (let i = 0; i < L; i++) {
    slEmptyBefore[i + 1] = slEmptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    slFilledBefore[i + 1] = slFilledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  // NOTE: noEmpty(a, b) is (slEmptyBefore[b] - slEmptyBefore[a] === 0) and
  // noFilled(a, b) is (slFilledBefore[b] - slFilledBefore[a] === 0), inlined
  // everywhere below: the closure calls cost ~2x the DP itself.

  // fwd[j][i]: first j blocks fit inside [0, i).
  const W1 = L + 1;
  const fwd = slFwd;
  // Boundary slots the loops below never write (fwd[j][0], bwd[j][L]):
  // a fresh allocation would read 0 here; the reused scratch must be
  // zeroed explicitly or stale values leak in from a previous line.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let i = 0; i <= L; i++) fwd[i] = slFilledBefore[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && slEmptyBefore[i] - slEmptyBefore[s] === 0) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j][i]: blocks j..k-1 fit inside [i, L).
  const W2 = L + 2;
  const bwd = slBwd;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = slFilledBefore[L] - slFilledBefore[i] === 0 ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && slEmptyBefore[e] - slEmptyBefore[i] === 0) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }

  // canFill via a difference array over block placements (O(k*L) total).
  const fillMark = slFillMark;
  for (let i = 0; i <= L; i++) fillMark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    const prev = j * W1;
    const next = (j + 1) * W2;
    for (let s = 0; s + len <= L; s++) {
      if (slEmptyBefore[s + len] - slEmptyBefore[s] !== 0) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[next + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    // canEmpty[c]: some split of the blocks leaves cell c empty.
    let e = false;
    if (line[c] !== FILLED) {
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
          e = true;
          break;
        }
      }
    }
    if (!f && !e) return false;
    if (line[c] === FILLED && !f) return false;
    if (line[c] === EMPTY && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// Count a line's consistent placements, saturating at `cap + 1` (plain
// Number arithmetic, no enumeration, no allocation beyond reused scratch).
// Used to find the most constrained line cheaply; only that line's
// placements are then enumerated.
const slCount = new Int32Array((SL_MAX + 1) * (SL_MAX + 1));
function countPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const cnt = slCount;
  const limit = cap + 1;
  slEmptyBefore[0] = 0;
  slFilledBefore[0] = 0;
  for (let i = 0; i < L; i++) {
    slEmptyBefore[i + 1] = slEmptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    slFilledBefore[i + 1] = slFilledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  for (let i = 0; i <= L; i++) cnt[i] = slFilledBefore[i] === 0 ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    cnt[base] = 0;
    for (let i = 1; i <= L; i++) {
      let v = line[i - 1] !== FILLED ? cnt[base + i - 1] : 0;
      const s = i - len;
      if (s >= 0 && slEmptyBefore[i] - slEmptyBefore[s] === 0) {
        if (j === 1) v += cnt[s];
        else if (s >= 1 && line[s - 1] !== FILLED) v += cnt[prev + s - 1];
      }
      cnt[base + i] = v > limit ? limit : v;
    }
  }
  return cnt[k * W1 + L];
}

// Lines propagate changed (rows/columns it wrote a cell in), reported so
// the search can invalidate just those lines' cached placement counts.
// Module scratch: propagate is never re-entered.
const propChangedRows = new Uint8Array(SL_MAX);
const propChangedCols = new Uint8Array(SL_MAX);
// Reused propagate scratch (single-threaded, never re-entered).
const propRowDirty = new Uint8Array(SL_MAX);
const propColDirty = new Uint8Array(SL_MAX);
const propRowBuf = new Int8Array(SL_MAX);
const propRowOut = new Int8Array(SL_MAX);
const propColBuf = new Int8Array(SL_MAX);
const propColOut = new Int8Array(SL_MAX);

// ------------------------------------------------------------ propagation
// Propagate one puzzle grid to a fixed point. `work` is a {n} counter of
// line solves spent (shared budget accounting). Returns 'solved' | 'stuck' |
// 'contradiction'. Dirty flags limit re-solves to lines touched since the
// last pass; `seedRows`/`seedCols` restrict the first pass when given.
function propagate(puzzle, grid, work, seedRows, seedCols) {
  const W = puzzle.width;
  const H = puzzle.height;
  propChangedRows.fill(0);
  propChangedCols.fill(0);
  const rowDirty = propRowDirty;
  const colDirty = propColDirty;
  const rowBuf = propRowBuf;
  const rowOut = propRowOut;
  const colBuf = propColBuf;
  const colOut = propColOut;
  rowDirty.fill(1, 0, H);
  colDirty.fill(1, 0, W);
  if (seedRows) {
    rowDirty.fill(0, 0, H);
    colDirty.fill(0, 0, W);
    for (const y of seedRows) rowDirty[y] = 1;
    for (const x of seedCols) colDirty[x] = 1;
  }
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      work.n++;
      if (!solveLine(rowBuf.subarray(0, W), puzzle.rows[y], rowOut.subarray(0, W))) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          propChangedRows[y] = 1;
          propChangedCols[x] = 1;
          work.set = (work.set ?? 0) + 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      work.n++;
      if (!solveLine(colBuf.subarray(0, H), puzzle.cols[x], colOut.subarray(0, H))) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          propChangedRows[y] = 1;
          propChangedCols[x] = 1;
          work.set = (work.set ?? 0) + 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

// Whether a complete grid satisfies every clue.
function verify(puzzle, grid) {
  const W = puzzle.width;
  const H = puzzle.height;
  const lineClue = (cells) => {
    const out = [];
    let run = 0;
    for (const c of cells) {
      if (c === FILLED) run++;
      else if (run > 0) {
        out.push(run);
        run = 0;
      }
    }
    if (run > 0) out.push(run);
    return out;
  };
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) {
    if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), puzzle.rows[y])) return false;
  }
  for (let x = 0; x < W; x++) {
    const col = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
    if (!same(lineClue(col), puzzle.cols[x])) return false;
  }
  return true;
}

// ------------------------------------------------- placement enumeration
// All placements of `clue` on `line` (length L) consistent with the known
// cells, as full lines (FILLED/EMPTY per cell). Stops and returns null once
// more than `cap` placements exist. `work` counts placements enumerated.
function placements(line, clue, cap, work) {
  const L = line.length;
  const k = clue.length;
  const out = [];
  const cur = new Int8Array(L).fill(EMPTY);
  // suffixMin[j]: minimum cells blocks j.. need (blocks + mandatory gaps).
  const suffixMin = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) suffixMin[j] = suffixMin[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
  let aborted = false;
  const rec = (j, pos) => {
    if (aborted) return;
    if (j === k) {
      // Tail cells must not be FILLED.
      for (let i = pos; i < L; i++) if (line[i] === FILLED) return;
      work.n++;
      if (out.length > cap) {
        aborted = true;
        return;
      }
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    for (let s = pos; s + suffixMin[j] <= L; s++) {
      // Gap [pos, s) must hold no FILLED cell.
      let bad = false;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) {
        bad = true;
        break;
      }
      if (bad) break; // a FILLED cell in the gap blocks every later start too
      // Block [s, s+len) must hold no EMPTY cell.
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) {
        bad = true;
        break;
      }
      if (bad) continue;
      // Separator after the block (unless last) must not be FILLED.
      if (j + 1 < k && line[s + len] === FILLED) continue;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      rec(j + 1, s + len + 1);
      for (let i = s; i < s + len; i++) cur[i] = EMPTY;
      if (aborted) return;
      // If the cell at s is FILLED, no later start can cover it with this
      // block (it would have to start after s, leaving it in a gap).
      if (line[s] === FILLED) break;
    }
  };
  rec(0, 0);
  return aborted ? null : out;
}

// A line's cells as a read-only view (rows: a subarray, no copy) or a
// gathered copy (columns). Callers only read the line, never write it.
function lineCells(puzzle, grid, isRow, idx) {
  const W = puzzle.width;
  const H = puzzle.height;
  if (isRow) {
    const line = new Int8Array(W);
    for (let x = 0; x < W; x++) line[x] = grid[idx * W + x];
    return line;
  }
  const line = new Int8Array(H);
  for (let y = 0; y < H; y++) line[y] = grid[y * W + idx];
  return line;
}

function setLine(puzzle, grid, isRow, idx, values) {
  const W = puzzle.width;
  if (isRow) {
    for (let x = 0; x < W; x++) grid[idx * W + x] = values[x];
  } else {
    for (let y = 0; y < grid.length / W; y++) grid[y * W + idx] = values[y];
  }
}

// ------------------------------------------------------------- probing
// Full probing at the root: every unknown cell tried both ways on a copy
// (dirty-seeded propagation, so a trial that cascades nothing costs only
// its own row+column). A value that contradicts is ruled out and the other
// trial's forced cells become unconditional; cells both trials agree on
// are forced. Passes repeat until a pass moves nothing. Bounded by `work`
// units and by `trialCap` trials, so the cost is deterministic and cannot
// starve the search. Returns 'solved' | 'stuck' | 'contradiction'.
// (On medium puzzles this collapses the grid: i005 1874 -> 26 unknowns;
// on the biggest random ones it moves nothing, and the cap bounds the loss.)
function fullProbe(puzzle, grid, work, budget, trialCap) {
  const W = puzzle.width;
  const H = puzzle.height;
  let trials = 0;
  // Cells fixed by probing must re-trigger propagation on their lines:
  // dirty flags collect every row/column touched, re-propagated at the
  // end of each pass (without this, fixes never cascade and probing
  // stalls far above the fixpoint, e.g. i005 stuck at 954 unknowns).
  const dirtyRows = new Uint8Array(H);
  const dirtyCols = new Uint8Array(W);
  const mark = (cell) => {
    dirtyRows[(cell / W) | 0] = 1;
    dirtyCols[cell % W] = 1;
  };
  const markGrid = (other) => {
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] === UNKNOWN && other[i] !== UNKNOWN) {
        grid[i] = other[i];
        mark(i);
      }
    }
  };
  for (let pass = 0; pass < 20; pass++) {
    let changed = false;
    dirtyRows.fill(0);
    dirtyCols.fill(0);
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work.n > budget || trials >= trialCap) return 'stuck';
      const y = (cell / W) | 0;
      const x = cell % W;
      const results = [];
      for (const v of [FILLED, EMPTY]) {
        const trial = grid.slice();
        trial[cell] = v;
        const w2 = { n: 0, set: 0 };
        const st = propagate(puzzle, trial, w2, [y], [x]);
        work.n += w2.n;
        trials++;
        results.push({ status: st, grid: trial, set: w2.set });
        if (work.n > budget || trials >= trialCap) return 'stuck';
      }
      const [a, b] = results;
      const contradictions = (a.status === 'contradiction' ? 1 : 0) + (b.status === 'contradiction' ? 1 : 0);
      if (contradictions === 2) return 'contradiction';
      if (contradictions === 1) {
        const survivor = a.status === 'contradiction' ? b : a;
        grid[cell] = a.status === 'contradiction' ? EMPTY : FILLED;
        mark(cell);
        changed = true;
        if (survivor.status === 'solved') {
          grid.set(survivor.grid);
          return 'solved';
        }
        // The survivor only fixed more cells if its trial propagated.
        if ((survivor.set ?? 0) > 0) markGrid(survivor.grid);
      } else if (a.status === 'solved' || b.status === 'solved') {
        grid.set(a.status === 'solved' ? a.grid : b.grid);
        return 'solved';
      } else if ((a.set ?? 0) > 0 || (b.set ?? 0) > 0) {
        // Both trials merely stuck: only cells they agree on are forced.
        // Skipped outright when neither trial set a cell (nothing to
        // agree on beyond the probed cell itself, which differs).
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            mark(i);
            changed = true;
          }
        }
      }
    }
    // Re-propagate everything probing fixed this pass, so the next pass
    // trials see the fully cascaded grid.
    let anyDirty = false;
    for (let i = 0; i < H; i++) if (dirtyRows[i]) { anyDirty = true; break; }
    if (!anyDirty) for (let i = 0; i < W; i++) if (dirtyCols[i]) { anyDirty = true; break; }
    if (anyDirty) {
      const seedRows = [];
      const seedCols = [];
      for (let y = 0; y < H; y++) if (dirtyRows[y]) seedRows.push(y);
      for (let x = 0; x < W; x++) if (dirtyCols[x]) seedCols.push(x);
      const st = propagate(puzzle, grid, work, seedRows, seedCols);
      if (st === 'solved') return 'solved';
      if (st === 'contradiction') return 'contradiction';
      changed = true;
    }
    if (!changed) return 'stuck';
  }
  return 'stuck';
}

// ---------------------------------------------------------------- search
// DFS over whole-line placements. `budget` is a work-unit cap for this
// puzzle; `work` counts line solves + placements. Returns a solved grid or
// null (budget exhausted). Deterministic: fixed orders everywhere.
// DFS over whole-line placements. `budget` is a work-unit cap for this
// puzzle; `work` counts line solves + placement counts. Placement counts
// are cached per line along the search path (a count only shrinks as cells
// are fixed, so a stale cached count is a safe over-estimate for choosing
// the branch line); propagate reports exactly which lines it changed, and
// only those counts are refreshed. Deterministic: fixed orders everywhere.
function search(puzzle, budget) {
  const W = puzzle.width;
  const H = puzzle.height;
  const work = { n: 0 };
  const PLACE_CAP = 32;
  let nodes = 0;

  const allRows = Array.from({ length: H }, (_, i) => i);
  const allCols = Array.from({ length: W }, (_, i) => i);
  const visit = (grid, cache, seedRows, seedCols) => {
    if (work.n > budget) return null;
    nodes++;
    const st = propagate(puzzle, grid, work, seedRows, seedCols);
    if (work.n > budget) return null;
    if (st === 'contradiction') return null;
    if (st === 'solved') return grid;

    // Invalidate counts for lines propagate changed this node.
    for (let y = 0; y < H; y++) if (propChangedRows[y]) cache.r[y] = -1;
    for (let x = 0; x < W; x++) if (propChangedCols[x]) cache.c[x] = -1;

    // Refresh invalid counts and pick the line with the fewest
    // consistent placements (>1). Rows first; a count of 2 cannot be
    // beaten, so stop early.
    let best = null; // {isRow, idx, count}
    const countOf = (isRow, idx) => {
      const arr = isRow ? cache.r : cache.c;
      if (arr[idx] >= 0) return arr[idx];
      const clue = isRow ? puzzle.rows[idx] : puzzle.cols[idx];
      const line = lineCells(puzzle, grid, isRow, idx);
      let unknowns = 0;
      for (let i = 0; i < line.length; i++) if (line[i] === UNKNOWN) unknowns++;
      if (unknowns === 0) {
        arr[idx] = 0;
        return 0;
      }
      const n = countPlacements(line, clue, PLACE_CAP);
      work.n += 1; // counting a line costs about one line solve
      arr[idx] = n;
      return n;
    };
    for (let y = 0; y < H; y++) {
      const n = countOf(true, y);
      if (n > 1 && n <= PLACE_CAP && (best === null || n < best.count)) best = { isRow: true, idx: y, count: n };
      if (best !== null && best.count === 2) break;
      if (work.n > budget) return null;
    }
    if ((best === null || best.count > 2) && work.n <= budget) {
      for (let x = 0; x < W; x++) {
        const n = countOf(false, x);
        if (n > 1 && n <= PLACE_CAP && (best === null || n < best.count)) best = { isRow: false, idx: x, count: n };
        if (best !== null && best.count === 2) break;
        if (work.n > budget) return null;
      }
    }

    if (best !== null) {
      const clue = best.isRow ? puzzle.rows[best.idx] : puzzle.cols[best.idx];
      const line = lineCells(puzzle, grid, best.isRow, best.idx);
      const list = placements(line, clue, PLACE_CAP, work);
      if (list !== null && list.length > 1) {
        // Line probing (failed-placement elimination) on the branch line:
        // trial every placement with seeded propagation. A placement that
        // contradicts is dropped for this subtree; one that solves returns
        // at once; cells all surviving trials agree on are forced
        // unconditionally. Plain DFS cannot solve probe-dead puzzles (fresh
        // B-i006: 23,830 nodes at 2,000,000 work, unsolved) because a
        // contradiction found deep in the tree teaches it nothing on
        // backtrack; probing keeps that information at the node.
        const seedR = best.isRow ? [] : allRows;
        const seedC = best.isRow ? allCols : [];
        const survivors = [];
        const trialGrids = [];
        for (const place of list) {
          const g = grid.slice();
          setLine(puzzle, g, best.isRow, best.idx, place);
          const tst = propagate(puzzle, g, work, seedR, seedC);
          if (work.n > budget) return null;
          if (tst === 'contradiction') continue;
          if (tst === 'solved') return g;
          survivors.push(place);
          trialGrids.push(g);
        }
        if (survivors.length === 0) return null;
        if (survivors.length === 1) {
          const g = grid.slice();
          setLine(puzzle, g, best.isRow, best.idx, survivors[0]);
          const childCache = { r: cache.r.slice(), c: cache.c.slice() };
          if (best.isRow) childCache.r[best.idx] = -1;
          else childCache.c[best.idx] = -1;
          return visit(g, childCache, seedR, seedC);
        }
        // Force cells every surviving trial agrees on, then re-enter visit
        // (fresh branch line after re-propagation). Progress is guaranteed:
        // either a cell is forced here, or we branch below on fewer
        // placements than `list` held.
        let forced = 0;
        const fRows = [];
        const fCols = [];
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] !== UNKNOWN) continue;
          const v = trialGrids[0][i];
          if (v === UNKNOWN) continue;
          let agree = true;
          for (let t = 1; t < trialGrids.length; t++) {
            if (trialGrids[t][i] !== v) { agree = false; break; }
          }
          if (agree) {
            grid[i] = v;
            forced++;
            fRows.push((i / W) | 0);
            fCols.push(i % W);
          }
        }
        if (forced > 0) {
          for (const y of fRows) cache.r[y] = -1;
          for (const x of fCols) cache.c[x] = -1;
          return visit(grid, cache, fRows, fCols);
        }
        for (const place of survivors) {
          const g = grid.slice();
          setLine(puzzle, g, best.isRow, best.idx, place);
          const childCache = { r: cache.r.slice(), c: cache.c.slice() };
          if (best.isRow) childCache.r[best.idx] = -1;
          else childCache.c[best.idx] = -1;
          const r = visit(g, childCache, seedR, seedC);
          if (r !== null) return r;
          if (work.n > budget) return null;
        }
        return null;
      }
      // The count said branchable but enumeration disagrees (should not
      // happen): fall through to cell branching below.
    }

    // No branchable line: branch on the first unknown cell of the most
    // constrained line (fewest unknowns). No probing inside the search:
    // probing is a root-only phase (see below).
    let target = -1;
    let targetUnknowns = Infinity;
    const scanCell = (isRow, idx, len) => {
      const base = isRow ? idx * W : idx;
      const step = isRow ? 1 : W;
      let unknowns = 0;
      let first = -1;
      for (let i = 0; i < len; i++) {
        if (grid[base + i * step] === UNKNOWN) {
          unknowns++;
          if (first < 0) first = base + i * step;
        }
      }
      if (unknowns > 0 && unknowns < targetUnknowns) {
        targetUnknowns = unknowns;
        target = first;
      }
    };
    for (let y = 0; y < H; y++) scanCell(true, y, W);
    for (let x = 0; x < W; x++) scanCell(false, x, H);
    if (target < 0) return null;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[target] = v;
      const childCache = { r: cache.r.slice(), c: cache.c.slice() };
      childCache.r[(target / W) | 0] = -1;
      childCache.c[target % W] = -1;
      const r = visit(g, childCache, [(target / W) | 0], [target % W]);
      if (r !== null) return r;
      if (work.n > budget) return null;
    }
    return null;
  };

  const start = new Int8Array(W * H);
  // Root phase: propagate, then one bounded full-probing pass. The probe
  // budget is a slice of the puzzle budget, so probing can never starve
  // the search that follows.
  const rootSt = propagate(puzzle, start, work);
  if (rootSt === 'solved') return { solved: start, work: work.n, nodes };
  if (rootSt === 'contradiction') return { solved: null, work: work.n, nodes };
  const probeBudget = Math.min(budget, work.n + 90000);
  const probeTrials = puzzle.width * puzzle.height > 2500 ? 2000 : 14000;
  const probeSt = fullProbe(puzzle, start, work, probeBudget, probeTrials);
  if (probeSt === 'solved') return { solved: start, work: work.n, nodes };
  if (probeSt === 'contradiction') return { solved: null, work: work.n, nodes };
  const rootCache = { r: new Int32Array(H).fill(-1), c: new Int32Array(W).fill(-1) };
  const solved = visit(start, rootCache);
  return { solved, work: work.n, nodes };
}

// ------------------------------------------------------- per-puzzle budget
// Work budget by puzzle size (deterministic, clock-free). Big puzzles get
// only a probe-sized budget: the reference solver itself fails them with
// 2,000,000 work units, so a large budget there buys ~nothing and only
// risks the 60 s wall for the whole set; the budget covers the first 2,000
// probe trials plus a few search nodes, in case a fresh draw probes easier
// than practice. Small/medium budgets keep ~2x headroom over what practice
// needed (i005: 92k).
function budgetFor(puzzle) {
  const cells = puzzle.width * puzzle.height;
  if (cells <= 700) return 120000;
  if (cells <= 1500) return 150000;
  if (cells <= 2500) return 200000;
  return 12000;
}

// ------------------------------------------------------------------ main
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { solved } = search(puzzle, budgetFor(puzzle));
  const grid = solved ?? new Int8Array(puzzle.width * puzzle.height);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
