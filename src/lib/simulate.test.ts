import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import {
  shuffle,
  drawOpeningHand,
  handStats,
  simulateMany,
  probCardInOpening,
} from "./simulate";
import { normalizeName } from "./normalize";

// --- seeded RNG (mulberry32) for deterministic tests -----------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// --- test fixtures ----------------------------------------------------------
// A simple EDH-ish deck: 40 lands + 60 spells = 100-card library, plus a
// commander in the command zone (must NOT be drawn).
function makeDeck(): Deck {
  return {
    id: "d1",
    name: "Test Deck",
    source: "manual",
    cards: [
      { name: "Forest", count: 40 },
      { name: "Grizzly Bears", count: 30 },
      { name: "Llanowar Elves", count: 30 },
    ],
    commanders: [{ name: "Omnath, Locus of Mana", count: 1 }],
  };
}

function makeMeta(): Map<string, ScryfallCard> {
  const m = new Map<string, ScryfallCard>();
  m.set(normalizeName("Forest"), {
    name: "Forest",
    typeLine: "Basic Land — Forest",
    cmc: 0,
  });
  m.set(normalizeName("Grizzly Bears"), {
    name: "Grizzly Bears",
    typeLine: "Creature — Bear",
    cmc: 2,
  });
  m.set(normalizeName("Llanowar Elves"), {
    name: "Llanowar Elves",
    typeLine: "Creature — Elf Druid",
    cmc: 1,
  });
  // The commander should never surface; give it meta anyway to be safe.
  m.set(normalizeName("Omnath, Locus of Mana"), {
    name: "Omnath, Locus of Mana",
    typeLine: "Legendary Creature — Elemental",
    cmc: 4,
  });
  return m;
}

describe("shuffle", () => {
  it("returns a permutation (same multiset) and does not mutate input", () => {
    const rng = mulberry32(42);
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const snapshot = input.slice();
    const out = shuffle(input, rng);
    expect(out).toHaveLength(input.length);
    expect([...out].sort((a, b) => a - b)).toEqual(snapshot);
    // input untouched
    expect(input).toEqual(snapshot);
  });

  it("produces a different order than the input (for a seed)", () => {
    const rng = mulberry32(7);
    const input = Array.from({ length: 50 }, (_, i) => i);
    const out = shuffle(input, rng);
    expect(out).not.toEqual(input);
  });
});

describe("drawOpeningHand", () => {
  it("draws exactly handSize cards", () => {
    const rng = mulberry32(1);
    const hand = drawOpeningHand(makeDeck(), 7, rng);
    expect(hand).toHaveLength(7);
  });

  it("never includes the commander (command zone excluded)", () => {
    const deck = makeDeck();
    const commanderKey = normalizeName("Omnath, Locus of Mana");
    for (let s = 0; s < 200; s++) {
      const rng = mulberry32(1000 + s);
      const hand = drawOpeningHand(deck, 7, rng);
      expect(hand.every((c) => c.key !== commanderKey)).toBe(true);
    }
  });
});

describe("handStats", () => {
  it("counts lands and averages cmc against a fake meta map", () => {
    const meta = makeMeta();
    const hand = [
      { name: "Forest", key: normalizeName("Forest") },
      { name: "Forest", key: normalizeName("Forest") },
      { name: "Grizzly Bears", key: normalizeName("Grizzly Bears") },
      { name: "Llanowar Elves", key: normalizeName("Llanowar Elves") },
    ];
    const stats = handStats(hand, meta);
    expect(stats.lands).toBe(2);
    // cmc: 0 + 0 + 2 + 1 = 3 over 4 cards = 0.75
    expect(stats.avgCmc).toBeCloseTo(0.75, 6);
  });

  it("treats missing cmc as 0", () => {
    const meta = new Map<string, ScryfallCard>();
    meta.set("mystery", { name: "Mystery", typeLine: "Artifact" });
    const stats = handStats([{ name: "Mystery", key: "mystery" }], meta);
    expect(stats.lands).toBe(0);
    expect(stats.avgCmc).toBe(0);
  });

  it("returns zeros for an empty hand", () => {
    expect(handStats([], makeMeta())).toEqual({ lands: 0, avgCmc: 0 });
  });
});

describe("simulateMany", () => {
  it("landDistribution sums to ~1 and keepablePct in [0,100]", () => {
    const rng = mulberry32(99);
    const sim = simulateMany(makeDeck(), makeMeta(), { trials: 3000, rng });
    const total = sim.landDistribution.reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(1, 6);
    expect(sim.keepablePct).toBeGreaterThanOrEqual(0);
    expect(sim.keepablePct).toBeLessThanOrEqual(100);
    expect(sim.trials).toBe(3000);
  });

  it("avgLands is close to the hypergeometric expectation", () => {
    // 40 lands of 100, opening 7 -> E[lands] = 7 * 40/100 = 2.8
    const rng = mulberry32(123);
    const sim = simulateMany(makeDeck(), makeMeta(), { trials: 8000, rng });
    expect(sim.avgLands).toBeGreaterThan(2.6);
    expect(sim.avgLands).toBeLessThan(3.0);
  });

  it("expectedLandsByTurn is monotonically non-decreasing", () => {
    const rng = mulberry32(55);
    const sim = simulateMany(makeDeck(), makeMeta(), {
      trials: 3000,
      maxTurn: 10,
      rng,
    });
    expect(sim.expectedLandsByTurn).toHaveLength(11);
    for (let i = 1; i < sim.expectedLandsByTurn.length; i++) {
      expect(sim.expectedLandsByTurn[i]).toBeGreaterThanOrEqual(
        sim.expectedLandsByTurn[i - 1] - 1e-9,
      );
    }
    // turn 0 equals opening-hand avg lands.
    expect(sim.expectedLandsByTurn[0]).toBeCloseTo(sim.avgLands, 6);
  });

  it("atLeastLands is non-increasing and atLeastLands[0] === 1", () => {
    const rng = mulberry32(321);
    const sim = simulateMany(makeDeck(), makeMeta(), { trials: 3000, rng });
    expect(sim.atLeastLands[0]).toBeCloseTo(1, 6);
    for (let k = 1; k < sim.atLeastLands.length; k++) {
      expect(sim.atLeastLands[k]).toBeLessThanOrEqual(sim.atLeastLands[k - 1] + 1e-9);
    }
  });
});

describe("probCardInOpening", () => {
  it("matches the hand-computed hypergeometric within tolerance", () => {
    // Single copy of a card in a 100-card library, opening 7.
    // P(in opening 7) = 1 - C(99,7)/C(100,7) = 7/100 = 0.07
    const deck = makeDeck();
    const rng = mulberry32(2024);
    // Llanowar Elves has 30 copies; use a deck with a unique 1-of for the math.
    const singleDeck: Deck = {
      ...deck,
      cards: [
        { name: "Forest", count: 40 },
        { name: "Grizzly Bears", count: 59 },
        { name: "Sol Ring", count: 1 },
      ],
    };
    const p = probCardInOpening(singleDeck, normalizeName("Sol Ring"), {
      trials: 20000,
      rng,
    });
    expect(p).toBeGreaterThan(0.05);
    expect(p).toBeLessThan(0.09);
  });

  it("returns 0 when the target is not in the deck", () => {
    const rng = mulberry32(11);
    const p = probCardInOpening(makeDeck(), "nonexistent card", {
      trials: 500,
      rng,
    });
    expect(p).toBe(0);
  });
});
