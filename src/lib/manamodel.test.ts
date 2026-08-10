import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import { expectedManaByTurn, castabilityByTurn } from "./manamodel";

// --- fixtures --------------------------------------------------------------
function metaMap(entries: Record<string, Partial<ScryfallCard>>): Map<string, ScryfallCard> {
  const m = new Map<string, ScryfallCard>();
  for (const [name, c] of Object.entries(entries)) {
    m.set(normalizeName(name), { name, ...c });
  }
  return m;
}

function deck(cards: [string, number][], commanders: string[] = []): Deck {
  return {
    id: "d",
    name: "Test",
    source: "manual",
    cards: cards.map(([name, count]) => ({ name, count })),
    commanders: commanders.map((name) => ({ name, count: 1 })),
  };
}

// Deterministic PRNG (mulberry32) so trials are reproducible in tests.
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
const seeded = (seed: number) => () => mulberry32(seed); // fresh stream per call

const FOREST = { typeLine: "Basic Land — Forest", producedMana: ["G"], cmc: 0 };
const VANILLA = { typeLine: "Creature — Bear", cmc: 3 }; // nonland, no mana
const SIGNET = { typeLine: "Artifact", cmc: 2, producedMana: ["G"] }; // rock: +1 mana

const M = metaMap({
  Forest: FOREST,
  Bear: VANILLA,
  "Gruul Signet": SIGNET,
});

describe("manamodel — expectedManaByTurn", () => {
  it("returns one point per turn, mana monotonic non-decreasing", () => {
    const d = deck([
      ["Forest", 40],
      ["Bear", 59],
    ]);
    const pts = expectedManaByTurn(d, M, { maxTurn: 8, trials: 400, rng: mulberry32(1) });
    expect(pts).toHaveLength(8);
    expect(pts[0].turn).toBe(1);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].expectedMana).toBeGreaterThanOrEqual(pts[i - 1].expectedMana - 1e-9);
      expect(pts[i].expectedLandsInPlay).toBeGreaterThanOrEqual(
        pts[i - 1].expectedLandsInPlay - 1e-9,
      );
    }
  });

  it("an all-lands deck yields exactly `turn` mana each turn (1 land/turn)", () => {
    const d = deck([["Forest", 99]]);
    const pts = expectedManaByTurn(d, M, { maxTurn: 6, trials: 50, rng: mulberry32(7) });
    for (const p of pts) {
      expect(p.expectedMana).toBeCloseTo(p.turn, 6);
      expect(p.expectedLandsInPlay).toBeCloseTo(p.turn, 6);
    }
  });

  it("expected lands in play ~ land-ratio × cards seen (Karsten intuition)", () => {
    // 40 lands / 99, on the play → cards seen by turn 8 = 7 + 7 = 14.
    // Expected lands drawn ≈ (40/99) × 14 ≈ 5.66, and with 8 turns you can play
    // them all (1/turn), so expectedLandsInPlay(8) ≈ 5.66.
    const d = deck([
      ["Forest", 40],
      ["Bear", 59],
    ]);
    const pts = expectedManaByTurn(d, M, {
      maxTurn: 8,
      onThePlay: true,
      trials: 4000,
      rng: mulberry32(42),
    });
    const ratio = 40 / 99;
    const cardsSeen8 = 7 + 7;
    const expectLands8 = ratio * cardsSeen8; // ≈ 5.66
    expect(pts[7].expectedLandsInPlay).toBeCloseTo(expectLands8, 0); // within ~0.5
    // With no nonland producers, mana == lands in play.
    expect(pts[7].expectedMana).toBeCloseTo(pts[7].expectedLandsInPlay, 6);
  });

  it("doubler bonus raises expected mana when producers are online", () => {
    const d = deck([
      ["Forest", 35],
      ["Gruul Signet", 20], // mana rocks that come online and get the bonus
      ["Bear", 44],
    ]);
    const base = expectedManaByTurn(d, M, {
      maxTurn: 8,
      trials: 800,
      doublerBonusPerTap: 0,
      rng: seeded(99)(), // same seeded stream…
    });
    const boosted = expectedManaByTurn(d, M, {
      maxTurn: 8,
      trials: 800,
      doublerBonusPerTap: 1,
      rng: seeded(99)(), // …identical shuffles for a fair comparison
    });
    // By a late turn several rocks are online, so the bonus must add mana.
    expect(boosted[7].expectedMana).toBeGreaterThan(base[7].expectedMana);
  });
});

describe("manamodel — castabilityByTurn", () => {
  it("probabilities are in [0,1] and non-decreasing in turn per cmc bucket", () => {
    const d = deck([
      ["Forest", 40],
      ["Bear", 59],
    ]);
    const pts = castabilityByTurn(d, M, { maxTurn: 8, trials: 800, rng: mulberry32(5) });
    expect(pts).toHaveLength(8);
    for (const p of pts) {
      for (const c of [1, 2, 3, 4, 5, 6, 7]) {
        expect(p.byCmc[c]).toBeGreaterThanOrEqual(0);
        expect(p.byCmc[c]).toBeLessThanOrEqual(1);
      }
    }
    for (let i = 1; i < pts.length; i++) {
      for (const c of [1, 2, 3, 4, 5, 6, 7]) {
        expect(pts[i].byCmc[c]).toBeGreaterThanOrEqual(pts[i - 1].byCmc[c] - 1e-9);
      }
    }
  });

  it("cheaper spells are at least as castable as pricier ones on a given turn", () => {
    const d = deck([
      ["Forest", 40],
      ["Bear", 59],
    ]);
    const pts = castabilityByTurn(d, M, { maxTurn: 8, trials: 800, rng: mulberry32(11) });
    for (const p of pts) {
      for (let c = 2; c <= 7; c++) {
        expect(p.byCmc[c - 1]).toBeGreaterThanOrEqual(p.byCmc[c] - 1e-9);
      }
    }
  });
});
