// Pure hypergeometric-distribution math for MTG draw probabilities.
// No React, no I/O. Numerically stable via log-factorials so N up to ~100 and
// draws up to ~60 never overflow.

// --- log-factorial table + helpers -----------------------------------------

// Memoized natural-log-factorial. lnFact[i] = ln(i!). Grown on demand.
const lnFactCache: number[] = [0, 0];

function lnFactorial(n: number): number {
  if (n < 0 || !Number.isFinite(n)) return NaN;
  const i = Math.floor(n);
  for (let k = lnFactCache.length; k <= i; k++) {
    lnFactCache[k] = lnFactCache[k - 1] + Math.log(k);
  }
  return lnFactCache[i];
}

/** ln( C(n, r) ) via log-factorials. Returns -Infinity for invalid choose. */
function lnChoose(n: number, r: number): number {
  if (r < 0 || r > n || n < 0) return -Infinity;
  return lnFactorial(n) - lnFactorial(r) - lnFactorial(n - r);
}

// --- core distribution ------------------------------------------------------

/**
 * P(exactly k successes) when drawing n cards from a population of N that
 * contains K successes. Returns 0 for impossible / out-of-range parameters.
 */
export function hypergeometric(
  N: number,
  K: number,
  n: number,
  k: number,
): number {
  if (
    !Number.isFinite(N) ||
    !Number.isFinite(K) ||
    !Number.isFinite(n) ||
    !Number.isFinite(k)
  ) {
    return 0;
  }
  N = Math.floor(N);
  K = Math.floor(K);
  n = Math.floor(n);
  k = Math.floor(k);
  if (N < 0 || K < 0 || K > N || n < 0 || n > N) return 0;
  if (k < 0 || k > K || k > n) return 0;
  // Need at least (n - k) non-successes available.
  if (n - k > N - K) return 0;

  const lnP =
    lnChoose(K, k) + lnChoose(N - K, n - k) - lnChoose(N, n);
  const p = Math.exp(lnP);
  // Clamp tiny FP noise.
  if (p < 0) return 0;
  if (p > 1) return 1;
  return p;
}

/**
 * P(at least k successes) when drawing n from N with K successes. Default k=1.
 * Computed via the complement (sum of P(0..k-1)) when that is the shorter sum,
 * otherwise directly.
 */
export function hypergeometricAtLeast(
  N: number,
  K: number,
  n: number,
  k = 1,
): number {
  N = Math.floor(N);
  K = Math.floor(K);
  n = Math.floor(n);
  k = Math.floor(k);
  if (k <= 0) return 1;
  if (k > K || k > n) return 0;

  const maxSuccess = Math.min(K, n);
  // Direct sum length: maxSuccess - k + 1. Complement length: k.
  if (k <= maxSuccess - k + 1) {
    let comp = 0;
    for (let i = 0; i < k; i++) comp += hypergeometric(N, K, n, i);
    const p = 1 - comp;
    return p < 0 ? 0 : p > 1 ? 1 : p;
  }
  let acc = 0;
  for (let i = k; i <= maxSuccess; i++) acc += hypergeometric(N, K, n, i);
  return acc < 0 ? 0 : acc > 1 ? 1 : acc;
}

/**
 * Smallest number of cards drawn n such that P(>=k successes) >= target.
 * Returns Infinity if the target can never be reached (e.g. K < k, or even
 * drawing all N cards is not enough).
 */
export function drawsForProbability(
  N: number,
  K: number,
  target: number,
  k = 1,
): number {
  N = Math.floor(N);
  K = Math.floor(K);
  k = Math.floor(k);
  if (target <= 0) return 0;
  if (K < k) return Infinity;
  // Even drawing the entire library cannot beat the target -> unreachable.
  if (hypergeometricAtLeast(N, K, N, k) < target) return Infinity;
  for (let n = 0; n <= N; n++) {
    if (hypergeometricAtLeast(N, K, n, k) >= target) return n;
  }
  return Infinity;
}

/**
 * Array where index n (0..maxDraws) is P(>=k successes) after drawing n cards.
 */
export function curveByDraws(
  N: number,
  K: number,
  maxDraws: number,
  k = 1,
): number[] {
  const cap = Math.min(Math.floor(maxDraws), Math.floor(N));
  const out: number[] = [];
  for (let n = 0; n <= cap; n++) {
    out.push(hypergeometricAtLeast(N, K, n, k));
  }
  return out;
}

// --- combo (multiple distinct required cards) -------------------------------

/**
 * P(drawing at least one of EACH group) when drawing n cards from N.
 * Each group i has g_i disjoint copies (distinct cards). Computed EXACTLY via
 * inclusion-exclusion over the "missing group" events:
 *
 *   P(all present) = sum over subsets S of groups:
 *       (-1)^|S| * C(N - sum_{i in S} g_i, n) / C(N, n)
 *
 * where the term for subset S is P(none of the groups in S appear) =
 * hypergeometric-style draw avoiding all copies of those groups.
 *
 * Groups must be disjoint and sum(groups) <= N.
 */
export function comboAllPresent(
  groups: number[],
  N: number,
  n: number,
): number {
  N = Math.floor(N);
  n = Math.floor(n);
  const g = groups.map((x) => Math.floor(x)).filter((x) => x > 0);
  if (g.length === 0) return 1;
  const total = g.reduce((a, b) => a + b, 0);
  if (total > N) {
    throw new Error(
      `comboAllPresent: sum(groups)=${total} exceeds population N=${N}`,
    );
  }
  if (n < 0 || n > N) return 0;
  // Must draw at least one of each -> impossible if n < number of groups.
  if (n < g.length) return 0;

  const lnDenom = lnChoose(N, n);
  if (!Number.isFinite(lnDenom)) return 0;

  const m = g.length;
  let acc = 0;
  // Iterate over all 2^m subsets.
  for (let mask = 0; mask < 1 << m; mask++) {
    let removed = 0;
    let bits = 0;
    for (let i = 0; i < m; i++) {
      if (mask & (1 << i)) {
        removed += g[i];
        bits++;
      }
    }
    const remaining = N - removed;
    // Ways to draw n from the population with all subset-groups removed.
    const lnTerm = lnChoose(remaining, n);
    if (!Number.isFinite(lnTerm)) continue; // C = 0, term contributes nothing.
    const term = Math.exp(lnTerm - lnDenom);
    acc += (bits % 2 === 0 ? 1 : -1) * term;
  }
  if (acc < 0) return 0;
  if (acc > 1) return 1;
  return acc;
}

/**
 * Array where index n (0..maxDraws) is P(all groups present) after drawing n.
 */
export function comboByDraws(
  groups: number[],
  N: number,
  maxDraws: number,
): number[] {
  const cap = Math.min(Math.floor(maxDraws), Math.floor(N));
  const out: number[] = [];
  for (let n = 0; n <= cap; n++) {
    out.push(comboAllPresent(groups, N, n));
  }
  return out;
}
