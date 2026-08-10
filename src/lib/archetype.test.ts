import { describe, it, expect } from "vitest";
import type { Deck, DeckCard, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import { detectArchetype, templateRatios } from "./archetype";

function card(partial: Partial<ScryfallCard> & { name: string }): ScryfallCard {
  return partial;
}

/** Build a (deck, meta) pair from a list of [ScryfallCard, count] entries. */
function build(entries: [ScryfallCard, number][]): {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
} {
  const meta = new Map<string, ScryfallCard>();
  const cards: DeckCard[] = [];
  for (const [c, count] of entries) {
    meta.set(normalizeName(c.name), c);
    cards.push({ name: c.name, count });
  }
  return { deck: { id: "d", name: "T", source: "manual", cards }, meta };
}

describe("detectArchetype", () => {
  it("classifies a low-curve, creature-dense deck as aggro", () => {
    const goblin = card({
      name: "Goblin Guide",
      typeLine: "Creature — Goblin Scout",
      oracleText: "Haste",
      cmc: 1,
    });
    const bear = card({
      name: "Watchwolf",
      typeLine: "Creature — Wolf",
      oracleText: "",
      cmc: 2,
    });
    const { deck, meta } = build([
      [goblin, 20],
      [bear, 10],
    ]);
    const r = detectArchetype(deck, meta);
    expect(r.archetype).toBe("aggro");
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it("classifies a counter/interaction-heavy, high-curve deck as control", () => {
    const counter = card({
      name: "Counterspell",
      typeLine: "Instant",
      oracleText: "Counter target spell.",
      cmc: 2,
    });
    const removal = card({
      name: "Murder",
      typeLine: "Instant",
      oracleText: "Destroy target creature.",
      cmc: 3,
    });
    const wipe = card({
      name: "Wrath of God",
      typeLine: "Sorcery",
      oracleText: "Destroy all creatures.",
      cmc: 4,
    });
    const bigDraw = card({
      name: "Sphinx's Revelation",
      typeLine: "Instant",
      oracleText: "Draw three cards.",
      cmc: 6,
    });
    const { deck, meta } = build([
      [counter, 4],
      [removal, 4],
      [wipe, 3],
      [bigDraw, 2],
    ]);
    const r = detectArchetype(deck, meta);
    expect(r.archetype).toBe("control");
    expect(r.reasons.some((x) => /contrahechizos/i.test(x))).toBe(true);
  });

  it("falls back to midrange for a balanced deck", () => {
    const midCreature = card({
      name: "Loxodon Hierarch",
      typeLine: "Creature — Elephant Cleric",
      oracleText: "When Loxodon Hierarch enters, you gain 4 life.",
      cmc: 4,
    });
    const removal = card({
      name: "Murder",
      typeLine: "Instant",
      oracleText: "Destroy target creature.",
      cmc: 3,
    });
    const { deck, meta } = build([
      [midCreature, 8],
      [removal, 4],
    ]);
    const r = detectArchetype(deck, meta);
    expect(r.archetype).toBe("midrange");
  });
});

describe("templateRatios", () => {
  it("flags low ramp when the deck has few ramp cards", () => {
    const sol = card({
      name: "Sol Ring",
      typeLine: "Artifact",
      oracleText: "{T}: Add {C}{C}.",
      producedMana: ["C"],
      cmc: 1,
    });
    const filler = card({ name: "Grizzly Bears", typeLine: "Creature — Bear", oracleText: "", cmc: 2 });
    const { deck, meta } = build([
      [sol, 3], // only 3 ramp
      [filler, 20],
    ]);
    const rows = templateRatios(deck, meta);
    const ramp = rows.find((r) => r.key === "ramp")!;
    expect(ramp.have).toBe(3);
    expect(ramp.status).toBe("low");
  });

  it("marks lands ok at 38", () => {
    const island = card({
      name: "Island",
      typeLine: "Basic Land — Island",
      oracleText: "",
      producedMana: ["U"],
    });
    const filler = card({ name: "Grizzly Bears", typeLine: "Creature — Bear", oracleText: "", cmc: 2 });
    const { deck, meta } = build([
      [island, 38],
      [filler, 20],
    ]);
    const rows = templateRatios(deck, meta);
    const lands = rows.find((r) => r.key === "lands")!;
    expect(lands.have).toBe(38);
    expect(lands.status).toBe("ok");
  });
});
