import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import { analyzeCommander, parsePips } from "./commander";
import { normalizeName } from "./normalize";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function metaMap(cards: ScryfallCard[]): Map<string, ScryfallCard> {
  const m = new Map<string, ScryfallCard>();
  for (const c of cards) m.set(normalizeName(c.name), c);
  return m;
}

function deckWithCommanders(...names: string[]): Deck {
  return {
    id: "d1",
    name: "Test",
    source: "manual",
    cards: [],
    commanders: names.map((name) => ({ name, count: 1 })),
  };
}

// Fixtures --------------------------------------------------------------------

// Kinnan-like doubler: nonland permanent tapped for mana -> add one more.
const KINNAN: ScryfallCard = {
  name: "Kinnan, Bonder Prodigy",
  manaCost: "{1}{G}{U}",
  cmc: 3,
  typeLine: "Legendary Creature — Human Wizard",
  oracleText:
    "Whenever you tap a nonland permanent for mana, add one mana of any type that permanent produced.\n{5}{G}{U}: Look at the top of your library.",
  colorIdentity: ["G", "U"],
};

// Paid activated ability: {3}{U}{U}: draw two cards. Vanilla body otherwise.
const DRAWER: ScryfallCard = {
  name: "Blue Drawmancer",
  manaCost: "{2}{U}{U}",
  cmc: 4,
  typeLine: "Legendary Creature — Merfolk Wizard",
  oracleText: "{3}{U}{U}: Draw two cards. Activate only as a sorcery.",
  colorIdentity: ["U"],
};

// Vanilla commander: no doubler, no activated ability.
const VANILLA: ScryfallCard = {
  name: "Big Dumb Beater",
  manaCost: "{4}{R}{R}",
  cmc: 6,
  typeLine: "Legendary Creature — Giant Warrior",
  oracleText: "Trample",
  colorIdentity: ["R"],
};

// Pure LAND doubler — must NOT be flagged as a (nonland) mana doubler.
const LAND_DOUBLER: ScryfallCard = {
  name: "Landy McDoubler",
  manaCost: "{2}{G}",
  cmc: 3,
  typeLine: "Legendary Creature — Elemental",
  oracleText:
    "Whenever a land is tapped for mana, add one additional mana of any type that land produced.",
  colorIdentity: ["G"],
};

// Mana Reflection-ish: nonland "twice"/double phrasing.
const REFLECTION: ScryfallCard = {
  name: "Mirror of Mana",
  manaCost: "{4}{G}",
  cmc: 5,
  typeLine: "Legendary Enchantment",
  oracleText:
    "If you tap a permanent for mana, it produces twice as much of that mana instead.",
  colorIdentity: ["G"],
};

// Tap-only activated ability ({T}: effect) — manaCost should be 0.
const TAPPER: ScryfallCard = {
  name: "Tappy Tapster",
  manaCost: "{1}{W}",
  cmc: 2,
  typeLine: "Legendary Creature — Human",
  oracleText: "{T}: Add {W}.",
  colorIdentity: ["W"],
};

// ---------------------------------------------------------------------------
// parsePips
// ---------------------------------------------------------------------------

describe("parsePips", () => {
  it("counts basic colored pips", () => {
    expect(parsePips("{1}{G}{U}")).toEqual({ G: 1, U: 1 });
  });

  it("ignores generic, X and colorless", () => {
    expect(parsePips("{2}{X}{C}")).toEqual({});
  });

  it("counts repeated pips of the same color", () => {
    expect(parsePips("{2}{U}{U}")).toEqual({ U: 2 });
  });

  it("counts hybrid pips for BOTH colors", () => {
    expect(parsePips("{W/U}")).toEqual({ W: 1, U: 1 });
  });

  it("counts phyrexian pips for the color only", () => {
    expect(parsePips("{U/P}")).toEqual({ U: 1 });
  });

  it("handles a mix of hybrid, phyrexian and generic", () => {
    // {2} generic ignored, {G/U} -> G+U, {B/P} -> B
    expect(parsePips("{2}{G/U}{B/P}")).toEqual({ G: 1, U: 1, B: 1 });
  });

  it("returns empty for undefined / empty cost", () => {
    expect(parsePips(undefined)).toEqual({});
    expect(parsePips("")).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// analyzeCommander — mana doubler
// ---------------------------------------------------------------------------

describe("analyzeCommander — mana doubler", () => {
  it("flags a Kinnan-like nonland doubler with bonus 1 and correct pips/cmc", () => {
    const deck = deckWithCommanders("Kinnan, Bonder Prodigy");
    const [p] = analyzeCommander(deck, metaMap([KINNAN]));
    expect(p.isManaDoubler).toBe(true);
    expect(p.doublerBonus).toBe(1);
    expect(p.pips).toEqual({ G: 1, U: 1 });
    expect(p.cmc).toBe(3);
    expect(p.name).toBe("Kinnan, Bonder Prodigy");
  });

  it("flags a 'twice as much' nonland/permanent reflection with bonus 1 (simplified)", () => {
    const deck = deckWithCommanders("Mirror of Mana");
    const [p] = analyzeCommander(deck, metaMap([REFLECTION]));
    expect(p.isManaDoubler).toBe(true);
    expect(p.doublerBonus).toBe(1);
  });

  it("does NOT flag a pure land doubler", () => {
    const deck = deckWithCommanders("Landy McDoubler");
    const [p] = analyzeCommander(deck, metaMap([LAND_DOUBLER]));
    expect(p.isManaDoubler).toBe(false);
    expect(p.doublerBonus).toBe(0);
  });

  it("does NOT flag a vanilla commander", () => {
    const deck = deckWithCommanders("Big Dumb Beater");
    const [p] = analyzeCommander(deck, metaMap([VANILLA]));
    expect(p.isManaDoubler).toBe(false);
    expect(p.doublerBonus).toBe(0);
    expect(p.activated).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// analyzeCommander — activated ability
// ---------------------------------------------------------------------------

describe("analyzeCommander — activated ability", () => {
  it("extracts a paid activated ability ({3}{U}{U}: draw two cards)", () => {
    const deck = deckWithCommanders("Blue Drawmancer");
    const [p] = analyzeCommander(deck, metaMap([DRAWER]));
    expect(p.activated).toBeDefined();
    expect(p.activated!.manaCost).toBe(5);
    expect(p.activated!.costText).toBe("{3}{U}{U}");
    expect(p.activated!.effect.toLowerCase()).toContain("draw");
  });

  it("treats a tap-only ability as activated with manaCost 0", () => {
    const deck = deckWithCommanders("Tappy Tapster");
    const [p] = analyzeCommander(deck, metaMap([TAPPER]));
    expect(p.activated).toBeDefined();
    expect(p.activated!.manaCost).toBe(0);
    expect(p.activated!.effect.toLowerCase()).toContain("add");
  });

  it("picks the first mana-costed ability when several bodies exist", () => {
    // Kinnan has a triggered line then a {5}{G}{U}: ... activated line.
    const deck = deckWithCommanders("Kinnan, Bonder Prodigy");
    const [p] = analyzeCommander(deck, metaMap([KINNAN]));
    expect(p.activated).toBeDefined();
    expect(p.activated!.costText).toBe("{5}{G}{U}");
    expect(p.activated!.manaCost).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// analyzeCommander — shape / multiple commanders
// ---------------------------------------------------------------------------

describe("analyzeCommander — shape", () => {
  it("returns one profile per commander (partners)", () => {
    const deck = deckWithCommanders("Blue Drawmancer", "Big Dumb Beater");
    const ps = analyzeCommander(deck, metaMap([DRAWER, VANILLA]));
    expect(ps).toHaveLength(2);
    expect(ps[0].name).toBe("Blue Drawmancer");
    expect(ps[1].name).toBe("Big Dumb Beater");
  });

  it("returns empty array for a deck with no commanders", () => {
    const deck: Deck = { id: "x", name: "n", source: "manual", cards: [] };
    expect(analyzeCommander(deck, metaMap([]))).toEqual([]);
  });

  it("still yields a profile (zeros) when metadata is missing", () => {
    const deck = deckWithCommanders("Unknown Card");
    const [p] = analyzeCommander(deck, metaMap([]));
    expect(p.name).toBe("Unknown Card");
    expect(p.cmc).toBe(0);
    expect(p.pips).toEqual({});
    expect(p.isManaDoubler).toBe(false);
    expect(p.activated).toBeUndefined();
  });
});
