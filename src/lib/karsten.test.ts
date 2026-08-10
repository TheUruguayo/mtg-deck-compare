import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import { sourcesNeeded, manaBaseHealth } from "./karsten";
import { colorSources } from "./mana";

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

describe("karsten — sourcesNeeded", () => {
  it("increases with pip count (holding the turn fixed)", () => {
    const t = 4;
    expect(sourcesNeeded(2, t)).toBeGreaterThan(sourcesNeeded(1, t));
    expect(sourcesNeeded(3, t)).toBeGreaterThan(sourcesNeeded(2, t));
  });

  it("decreases as you allow more turns (holding pips fixed)", () => {
    expect(sourcesNeeded(1, 1)).toBeGreaterThan(sourcesNeeded(1, 5));
    expect(sourcesNeeded(2, 2)).toBeGreaterThan(sourcesNeeded(2, 6));
  });

  it("is in the documented Karsten ballpark for a 99-card deck on curve", () => {
    expect(sourcesNeeded(1, 1)).toBeGreaterThanOrEqual(18);
    expect(sourcesNeeded(1, 1)).toBeLessThanOrEqual(21);
    expect(sourcesNeeded(2, 2)).toBeGreaterThanOrEqual(25);
    expect(sourcesNeeded(2, 2)).toBeLessThanOrEqual(29);
    expect(sourcesNeeded(3, 3)).toBeGreaterThanOrEqual(31);
  });

  it("returns 0 for non-positive pips and never fewer than `pips` sources", () => {
    expect(sourcesNeeded(0, 3)).toBe(0);
    expect(sourcesNeeded(-2, 3)).toBe(0);
    // Even far off-curve it never drops below the raw pip requirement.
    expect(sourcesNeeded(3, 20)).toBeGreaterThanOrEqual(3);
  });

  it("scales with deck size", () => {
    expect(sourcesNeeded(1, 1, 40)).toBeLessThan(sourcesNeeded(1, 1, 99));
  });
});

describe("karsten — manaBaseHealth", () => {
  const M = metaMap({
    Forest: { typeLine: "Basic Land — Forest", producedMana: ["G"] },
    Island: { typeLine: "Basic Land — Island", producedMana: ["U"] },
    "Blue Spell": { typeLine: "Instant", manaCost: "{1}{U}", cmc: 2, colorIdentity: ["U"] },
    "Green Spell": { typeLine: "Sorcery", manaCost: "{1}{G}", cmc: 2, colorIdentity: ["G"] },
    Kinnan: { typeLine: "Legendary Creature", colorIdentity: ["G", "U"] },
  });

  it("flags a commander color that is starved of sources", () => {
    // UG commander: 30 Forest (plenty of G) but only 3 Island (few U sources).
    const d = deck(
      [
        ["Forest", 30],
        ["Island", 3],
        ["Green Spell", 1],
        ["Blue Spell", 1],
        ["Blue Spell 2", 64], // filler to pad the deck (unknown meta, ignored)
      ],
      ["Kinnan"],
    );
    const health = manaBaseHealth(d, M);
    const byColor = Object.fromEntries(health.map((h) => [h.color, h]));

    expect(byColor.U).toBeDefined();
    expect(byColor.G).toBeDefined();

    // Green is well-supplied (30 sources ≥ need) → ok.
    expect(byColor.G.have).toBe(30);
    expect(byColor.G.status).toBe("ok");
    expect(byColor.G.delta).toBeGreaterThanOrEqual(0);

    // Blue only has 3 sources → far below the ~19 needed → veryLow.
    expect(byColor.U.have).toBe(3);
    expect(byColor.U.delta).toBeLessThan(0);
    expect(byColor.U.status).toBe("veryLow");
  });

  it("counts a mana rock toward `have` (colorSources fix)", () => {
    const RM = metaMap({
      Island: { typeLine: "Basic Land — Island", producedMana: ["U"] },
      "Sky Diamond": { typeLine: "Artifact", cmc: 2, producedMana: ["U"] }, // rock
      "Blue Spell": { typeLine: "Instant", manaCost: "{U}", cmc: 1, colorIdentity: ["U"] },
    });
    const d = deck([
      ["Island", 4],
      ["Sky Diamond", 1], // nonland producer → must add to U sources
      ["Blue Spell", 1],
    ]);

    // Direct check on the fixed colorSources: 4 Island + 1 rock = 5 U sources.
    const src = Object.fromEntries(colorSources(d, RM).map((s) => [s.color, s.sources]));
    expect(src.U).toBe(5);

    // And manaBaseHealth surfaces that same corrected `have`.
    const health = manaBaseHealth(d, RM);
    const u = health.find((h) => h.color === "U");
    expect(u?.have).toBe(5);
  });
});
