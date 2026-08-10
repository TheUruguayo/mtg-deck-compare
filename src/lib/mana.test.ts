import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import {
  commanderColors,
  isLandTutor,
  landColorsProvided,
  colorSources,
  colorAvailability,
  applyLandWhatIf,
} from "./mana";
import { librarySize } from "./deck";

// --- fixtures --------------------------------------------------------------
function meta(entries: Record<string, Partial<ScryfallCard>>): Map<string, ScryfallCard> {
  const m = new Map<string, ScryfallCard>();
  for (const [name, c] of Object.entries(entries)) {
    m.set(name.toLowerCase(), { name, ...c });
  }
  return m;
}

const M = meta({
  Forest: { typeLine: "Basic Land — Forest", producedMana: ["G"] },
  Island: { typeLine: "Basic Land — Island", producedMana: ["U"] },
  "Tropical Island": { typeLine: "Land — Forest Island", producedMana: ["G", "U"] },
  "Evolving Wilds": {
    typeLine: "Land",
    oracleText: "Sacrifice Evolving Wilds: Search your library for a basic land card.",
  },
  "Flooded Grove": {
    typeLine: "Land",
    oracleText: "Search your library for a Forest or Island card.",
  },
  "Elvish Mystic": { typeLine: "Creature — Elf Druid", cmc: 1, producedMana: ["G"] },
  "Big Spell": { typeLine: "Sorcery", cmc: 7 },
  Kinnan: { typeLine: "Legendary Creature", colorIdentity: ["G", "U"] },
});

function deck(cards: [string, number][], commanders: string[] = []): Deck {
  return {
    id: "d",
    name: "Test",
    source: "manual",
    cards: cards.map(([name, count]) => ({ name, count })),
    commanders: commanders.map((name) => ({ name, count: 1 })),
  };
}

describe("mana — commander colors & tutors", () => {
  it("reads commander color identity", () => {
    expect(commanderColors(deck([], ["Kinnan"]), M)).toEqual(["U", "G"]);
  });

  it("detects land tutors and their fetchable colors", () => {
    expect(isLandTutor(M.get("evolving wilds"))).toBe(true);
    expect(isLandTutor(M.get("forest"))).toBe(false);
    expect(isLandTutor(M.get("big spell"))).toBe(false);
    // Named fetch → only Forest/Island colors.
    expect(landColorsProvided(M.get("flooded grove"), ["W", "U", "B", "R", "G"]).sort()).toEqual(
      ["G", "U"],
    );
    // Generic fetch → the fallback (commander) colors.
    expect(landColorsProvided(M.get("evolving wilds"), ["U", "G"]).sort()).toEqual(["G", "U"]);
  });
});

describe("mana — color sources", () => {
  it("counts land AND nonland producers per color, weighting copies and flexible fetches", () => {
    const d = deck(
      [
        ["Forest", 5],
        ["Island", 4],
        ["Evolving Wilds", 1], // generic fetch → +1 to both U and G (commander UG)
        ["Elvish Mystic", 1], // nonland mana dork producing G → now counts as a G source
      ],
      ["Kinnan"],
    );
    const src = colorSources(d, M);
    const byColor = Object.fromEntries(src.map((s) => [s.color, s.sources]));
    expect(byColor.G).toBe(7); // 5 Forest + 1 fetch + 1 Elvish Mystic (dork)
    expect(byColor.U).toBe(5); // 4 Island + 1 fetch
    expect(byColor.W).toBe(0);
  });

  it("counts a colored mana rock as a source but ignores colorless-only producers", () => {
    const RM = meta({
      "Signet UG": { typeLine: "Artifact", cmc: 2, producedMana: ["U", "G"] },
      "Sol Ring": { typeLine: "Artifact", cmc: 1, producedMana: ["C"] },
    });
    const d = deck(
      [
        ["Signet UG", 1], // rock → +1 U and +1 G
        ["Sol Ring", 1], // colorless only → no color source
      ],
      [],
    );
    const byColor = Object.fromEntries(
      colorSources(d, RM).map((s) => [s.color, s.sources]),
    );
    expect(byColor.U).toBe(1);
    expect(byColor.G).toBe(1);
    expect(byColor.W).toBe(0);
    expect(byColor.R).toBe(0);
  });
});

describe("mana — color availability by turn", () => {
  it("is monotonic non-decreasing per color and starts at the opening hand", () => {
    const d = deck([["Forest", 20], ["Island", 15], ["Big Spell", 64]], ["Kinnan"]);
    const pts = colorAvailability(d, M, { maxTurn: 6, onThePlay: true });
    expect(pts[0].turn).toBe(0);
    expect(pts[0].cardsSeen).toBe(7);
    for (const color of ["U", "G"] as const) {
      for (let i = 1; i < pts.length; i++) {
        expect(pts[i].probByColor[color]!).toBeGreaterThanOrEqual(
          pts[i - 1].probByColor[color]!,
        );
      }
      // With 15–20 sources in 99, ≥1 by the opening hand is quite likely.
      expect(pts[0].probByColor[color]!).toBeGreaterThan(0.5);
    }
  });
});

describe("mana — land what-if", () => {
  it("swaps N nonlands (highest cmc first) for N basics, keeping size", () => {
    const d = deck([
      ["Forest", 10],
      ["Big Spell", 3], // cmc 7 → cut first
      ["Elvish Mystic", 5], // cmc 1
    ]);
    const before = librarySize(d);
    const after = applyLandWhatIf(d, M, "U", 3);
    expect(librarySize(after)).toBe(before); // size preserved
    const island = after.cards.find((c) => c.name === "Island");
    expect(island?.count).toBe(3);
    // The 3 Big Spells (highest cmc) were removed.
    expect(after.cards.find((c) => c.name === "Big Spell")).toBeUndefined();
    expect(after.cards.find((c) => c.name === "Elvish Mystic")?.count).toBe(5);
  });

  it("no-op for count <= 0", () => {
    const d = deck([["Forest", 10]]);
    expect(applyLandWhatIf(d, M, "U", 0)).toBe(d);
  });
});
