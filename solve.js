// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff, MIT, derived from
// jsdiff 9.0.0). Returns exactly makefun-diff's patch for every input { old, new }.
//
// Same rule, faster execution. The reference builds one linked-list path object per
// (d, k) step of Myers's greedy search and compares line strings in every snake
// step; this module instead:
//   - interns each distinct line to a small integer id once, so every line
//     comparison in the search is one integer compare. Lines are interned from
//     the split parts directly (a line is its part plus whether it is the
//     text's last, newline-less line), so no line string is ever built except
//     for the lines the patch actually writes;
//   - runs Myers's greedy search over Int32Array V-traces (one array per d,
//     holding the furthest x reached after the snake, stored as x+1 with 0
//     for an unreachable diagonal), with the reference's exact recurrence:
//     the deletion candidate wins every tie, a move past either text's end
//     is no candidate, no edge diagonal is pruned;
//   - backtracks from the first (d, k) that reaches both ends, using the
//     stored V rows to recover the exact same edit script, then renders the
//     patch with the reference's hunk rule (3 kept lines of context, runs at
//     most 6 kept lines apart share a hunk).
//
// No dependency, no I/O, no caching between cases: run() is pure per input.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;

/** A line as the patch writes it: its op, the part, a newline, and "%" on a line of its own when it had none. */
function written(op, part, isLast) {
  return isLast ? op + part + '\n%\n' : op + part + '\n';
}

/**
 * The runs of the edit script of id-arrays a (length n) into b (length m):
 * [{ kind, count }] in order, by the reference's rule (common prefix/suffix
 * already trimmed by the caller, so this is the middle only).
 */
function editRuns(a, b, n, m) {
  if (n === 0 && m === 0) return [];
  // Vs[d] = Int32Array(2d+1): Vs[d][k+d] is the furthest x (old lines consumed)
  // reached on diagonal k after the snake, stored as x+1, or 0 when the
  // diagonal is unreachable at that depth.
  const Vs = [];
  const v0 = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < n && y < m && a[x] === b[y]) { x++; y++; }
  v0[0] = x + 1;
  Vs.push(v0);
  let D = -1;
  let K = 0;
  if (x === n && y === m) {
    D = 0;
  } else {
    outer: for (let d = 1; d <= n + m; d++) {
      const v = new Int32Array(2 * d + 1);
      const vp = Vs[d - 1];
      const vplen = vp.length;
      // Running indexes into vp: for k, the deletion candidate lives at
      // k+d-2 (diagonal k-1) and the insertion candidate at k+d (diagonal k+1).
      let ip = -2;
      let iq = 0;
      for (let k = -d; k <= d; k += 2, ip += 2, iq += 2) {
        // Deletion candidate from diagonal k-1: x after the deletion is sd
        // (its stored value), valid only while its x stays below n.
        let xd = -1;
        if (ip >= 0) {
          const sd = vp[ip];
          if (sd !== 0 && sd - 1 < n) xd = sd + 1; // stored value of x after
        }
        // Insertion candidate from diagonal k+1: x is unchanged (si-1),
        // valid only while its y stays below m.
        let xi = -1;
        if (iq < vplen) {
          const si = vp[iq];
          if (si !== 0 && si - k - 2 < m) xi = si; // stored value of x after
        }
        if (xd < 0 && xi < 0) continue;
        // The deletion wins every tie, as in the reference (xd and xi are
        // the candidates' stored values, x+1, so the comparison is on x).
        let xx = xd >= xi ? xd - 1 : xi - 1;
        let yy = xx - k;
        while (xx < n && yy < m && a[xx] === b[yy]) { xx++; yy++; }
        v[k + d] = xx + 1;
        if (xx === n && yy === m) { D = d; K = k; Vs.push(v); break outer; }
      }
      Vs.push(v);
    }
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack from (n, m) on diagonal K at depth D. At each depth the previous
  // diagonal is re-decided from Vs[d-1] by the same rule the forward search
  // used, which pins the snake's start exactly (prev_x, prev_y); the diagonal
  // steps back to it are the kept lines, then one edit step.
  const ops = []; // single steps, from the end backwards: 0 = keep, 1 = delete, 2 = insert
  x = n;
  y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const vp = Vs[d - 1];
    const vplen = vp.length;
    let xd = -1;
    const ip = k + d - 2;
    if (ip >= 0 && ip < vplen) {
      const sd = vp[ip];
      if (sd !== 0 && sd - 1 < n) xd = sd + 1;
    }
    let xi = -1;
    const iq = k + d;
    if (iq >= 0 && iq < vplen) {
      const si = vp[iq];
      if (si !== 0 && si - k - 2 < m) xi = si;
    }
    const isDelete = xd >= 0 && (xi < 0 || xd >= xi);
    const pk = isDelete ? k - 1 : k + 1;
    const px = vp[pk + d - 1] - 1;
    const py = px - pk;
    while (x > px && y > py) { x--; y--; ops.push(0); }
    if (isDelete) { x--; ops.push(1); } else { y--; ops.push(2); }
  }
  // Any leading snake at depth 0 (only when D === 0, or the first diagonal run).
  while (x > 0 && y > 0) { x--; y--; ops.push(0); }

  // Merge the reversed single steps into runs, in order.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const kind = ops[i] === 0 ? KEEP : ops[i] === 1 ? DELETE : INSERT;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** make.fun's own patch of input.old into input.new, as one string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Split on '\n' only. parts[i] is line i without its '\n'; the last part is
  // the final line without a newline (or '' when the text ends in one, or is empty).
  const op = input.old.split('\n');
  const np = input.new.split('\n');
  const oLastPart = op.length - 1;
  const nLastPart = np.length - 1;
  const n = op[oLastPart] !== '' ? op.length : op.length - 1;
  const m = np[nLastPart] !== '' ? np.length : np.length - 1;
  const oLast = op[oLastPart] !== '' ? n - 1 : -1; // index of the old text's last (newline-less) line, or -1
  const nLast = np[nLastPart] !== '' ? m - 1 : -1;

  // Intern every distinct line part to an id (one Map for both texts, so equal
  // parts share an id); a line's id is its part's id doubled, plus one when it
  // is the text's last, newline-less line, so "foo\n" and a final "foo" differ.
  // The search then compares integers only, and no line string is built here.
  const ids = new Map();
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const s = op[i];
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    A[i] = id * 2;
  }
  if (oLast >= 0) A[oLast] += 1;
  for (let j = 0; j < m; j++) {
    const s = np[j];
    let id = ids.get(s);
    if (id === undefined) { id = ids.size; ids.set(s, id); }
    B[j] = id * 2;
  }
  if (nLast >= 0) B[nLast] += 1;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix), n - prefix - suffix, m - prefix - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, op[at], at === oLast));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, op[c.o + i], c.o + i === oLast));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, np[c.p + i], c.p + i === nLast));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, op[at], at === oLast));
  }
  return out.join('');
}
