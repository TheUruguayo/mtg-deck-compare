import { describe, it, expect } from "vitest";
import {
  hypergeometric,
  hypergeometricAtLeast,
  drawsForProbability,
  curveByDraws,
  comboAllPresent,
  comboByDraws,
} from "./probability";

describe("hypergeometric (exact)", () => {
  it("N=4,K=2,n=2,k=1 -> 5/6", () => {
    // P(exactly 1) = C(2,1)*C(2,1)/C(4,2) = 4/6; P(exactly 2) = 1/6.
    // P(>=1) = 5/6. But P(exactly 1) alone = 2/3.
    expect(hypergeometric(4, 2, 2, 1)).toBeCloseTo(4 / 6, 12);
    expect(hypergeometric(4, 2, 2, 2)).toBeCloseTo(1 / 6, 12);
    expect(hypergeometric(4, 2, 2, 0)).toBeCloseTo(1 / 6, 12);
  });

  it("probabilities over k sum to 1", () => {
    let sum = 0;
    for (let k = 0; k <= 7; k++) sum += hypergeometric(60, 25, 7, k);
    expect(sum).toBeCloseTo(1, 10);
  });

  it("returns 0 for impossible params", () => {
    expect(hypergeometric(60, 25, 7, 8)).toBe(0); // k > n
    expect(hypergeometric(60, 25, 7, 26)).toBe(0); // k > K
    expect(hypergeometric(60, 25, 61, 1)).toBe(0); // n > N
    expect(hypergeometric(60, 25, 7, -1)).toBe(0); // k < 0
    // n - k > N - K : draw 40, but only 35 non-lands exist -> need >=5 lands
    expect(hypergeometric(60, 25, 40, 0)).toBe(0);
  });
});

describe("land in opening hand", () => {
  it("P(>=1 of 25 lands in 7 from 60) ~ 0.9826 (exact known value)", () => {
    // C(35,7)/C(60,7) = P(0 lands) = 0.0174117...; complement = 0.9825883.
    const p = hypergeometricAtLeast(60, 25, 7, 1);
    expect(p).toBeCloseTo(0.9826, 3);
    expect(p).toBeGreaterThan(0.98);
    expect(p).toBeLessThan(0.985);
  });

  it("21 lands in 60 -> ~0.9602 (exact known value)", () => {
    // 1 - C(39,7)/C(60,7) = 0.96017436...
    const p = hypergeometricAtLeast(60, 21, 7, 1);
    expect(p).toBeCloseTo(0.9602, 3);
  });

  it("P(0 lands) is the complement", () => {
    const pZero = hypergeometric(60, 25, 7, 0);
    const pAtLeast1 = hypergeometricAtLeast(60, 25, 7, 1);
    expect(pZero + pAtLeast1).toBeCloseTo(1, 12);
  });
});

describe("hypergeometricAtLeast", () => {
  it("is monotonic non-decreasing in n", () => {
    let prev = -1;
    for (let n = 0; n <= 60; n++) {
      const p = hypergeometricAtLeast(60, 25, n, 1);
      expect(p).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = p;
    }
  });

  it("k<=0 -> 1, k>K -> 0", () => {
    expect(hypergeometricAtLeast(60, 25, 7, 0)).toBe(1);
    expect(hypergeometricAtLeast(60, 3, 7, 4)).toBe(0);
  });

  it("direct sum and complement agree (k=2)", () => {
    const p = hypergeometricAtLeast(99, 10, 20, 2);
    let manual = 0;
    for (let k = 2; k <= Math.min(10, 20); k++) manual += hypergeometric(99, 10, 20, k);
    expect(p).toBeCloseTo(manual, 10);
  });
});

describe("drawsForProbability", () => {
  it("returns the smallest n meeting target (boundary check)", () => {
    const target = 0.9;
    const n = drawsForProbability(60, 25, target, 1);
    // The returned n meets the target...
    expect(hypergeometricAtLeast(60, 25, n, 1)).toBeGreaterThanOrEqual(target);
    // ...and n-1 does NOT (true smallest).
    expect(hypergeometricAtLeast(60, 25, n - 1, 1)).toBeLessThan(target);
  });

  it("target 0 -> 0 draws", () => {
    expect(drawsForProbability(60, 25, 0, 1)).toBe(0);
  });

  it("unreachable -> Infinity", () => {
    // Only 1 copy but need 2 -> can never get 2 successes.
    expect(drawsForProbability(99, 1, 0.5, 2)).toBe(Infinity);
    // Only 3 copies, need 4 -> impossible regardless of target.
    expect(drawsForProbability(99, 3, 0.1, 4)).toBe(Infinity);
    // Target above 1 is impossible even drawing the whole library.
    expect(drawsForProbability(99, 40, 1.0001, 1)).toBe(Infinity);
  });

  it("full-library draw of the only copy reaches certainty (n=N)", () => {
    // K=1,k=1: drawing all 99 guarantees the card -> P=1 >= 0.9999.
    expect(drawsForProbability(99, 1, 0.9999, 1)).toBe(99);
  });

  it("K==k with target 1 needs the whole library", () => {
    expect(drawsForProbability(10, 1, 1, 1)).toBe(10);
  });
});

describe("curveByDraws", () => {
  it("index n equals hypergeometricAtLeast(N,K,n,k)", () => {
    const curve = curveByDraws(99, 12, 15, 1);
    expect(curve.length).toBe(16);
    for (let n = 0; n <= 15; n++) {
      expect(curve[n]).toBeCloseTo(hypergeometricAtLeast(99, 12, n, 1), 12);
    }
    expect(curve[0]).toBe(0); // 0 draws, k=1 -> 0
  });
});

describe("comboAllPresent (inclusion-exclusion)", () => {
  it("two singletons in a 99-card deck drawn in 10: matches Monte-Carlo", () => {
    const N = 99;
    const groups = [1, 1];
    const n = 10;
    const exact = comboAllPresent(groups, N, n);

    // Monte-Carlo: two distinct cards at index 0 and 1 in a population.
    const trials = 200000;
    let hits = 0;
    for (let t = 0; t < trials; t++) {
      // Draw n distinct indices out of N via partial Fisher-Yates on a set.
      const drawn = new Set<number>();
      while (drawn.size < n) drawn.add(Math.floor(Math.random() * N));
      if (drawn.has(0) && drawn.has(1)) hits++;
    }
    const mc = hits / trials;
    // Loose tolerance for Monte-Carlo noise.
    expect(exact).toBeGreaterThan(mc - 0.02);
    expect(exact).toBeLessThan(mc + 0.02);
  });

  it("<= min over groups of hypergeometricAtLeast (sanity bound)", () => {
    const N = 99;
    const groups = [2, 3, 1];
    const n = 14;
    const combo = comboAllPresent(groups, N, n);
    const bound = Math.min(
      ...groups.map((g) => hypergeometricAtLeast(N, g, n, 1)),
    );
    expect(combo).toBeLessThanOrEqual(bound + 1e-12);
  });

  it("single group equals hypergeometricAtLeast(...,1)", () => {
    for (const n of [0, 1, 7, 20]) {
      expect(comboAllPresent([4], 99, n)).toBeCloseTo(
        hypergeometricAtLeast(99, 4, n, 1),
        10,
      );
    }
  });

  it("empty groups -> 1; n < #groups -> 0", () => {
    expect(comboAllPresent([], 99, 7)).toBe(1);
    expect(comboAllPresent([1, 1, 1], 99, 2)).toBe(0);
  });

  it("throws when sum(groups) > N", () => {
    expect(() => comboAllPresent([50, 60], 99, 10)).toThrow();
  });
});

describe("comboByDraws", () => {
  it("index n equals comboAllPresent", () => {
    const groups = [1, 2];
    const curve = comboByDraws(groups, 99, 12);
    expect(curve.length).toBe(13);
    for (let n = 0; n <= 12; n++) {
      expect(curve[n]).toBeCloseTo(comboAllPresent(groups, 99, n), 12);
    }
  });
});
