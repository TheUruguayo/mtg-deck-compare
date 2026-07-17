import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import {
  manaCurve,
  typeBreakdown,
  pipBalance,
  stats,
  colorIdentityViolations,
  singletonViolations,
} from "./manacurve";

function metaMap(cards: ScryfallCard[]): Map<string, ScryfallCard> {
  const m = new Map<string, ScryfallCard>();
  for (const c of cards) m.set(normalizeName(c.name), c);
  return m;
}

function deck(cards: { name: string; count: number }[], commanders: { name: string; count: number }[] = []): Deck {
  return {
    id: "d1",
    name: "Test",
    source: "manual",
    cards,
    commanders: commanders.length ? commanders : undefined,
  };
}

// Fixtures
const FOREST: ScryfallCard = {
  name: "Forest",
  typeLine: "Basic Land — Forest",
  producedMana: ["G"],
  colorIdentity: [],
};
const LLANOWAR: ScryfallCard = {
  name: "Llanowar Elves",
  manaCost: "{G}",
  cmc: 1,
  typeLine: "Creature — Elf Druid",
  oracleText: "{T}: Add {G}.",
  producedMana: ["G"],
  colors: ["G"],
  colorIdentity: ["G"],
  priceUsd: 0.25,
};
const COUNTERSPELL: ScryfallCard = {
  name: "Counterspell",
  manaCost: "{U}{U}",
  cmc: 2,
  typeLine: "Instant",
  oracleText: "Counter target spell.",
  colors: ["U"],
  colorIdentity: ["U"],
  priceUsd: 1.5,
};
const WRATH: ScryfallCard = {
  name: "Wrath of God",
  manaCost: "{2}{W}{W}",
  cmc: 4,
  typeLine: "Sorcery",
  oracleText: "Destroy all creatures. They can't be regenerated.",
  colors: ["W"],
  colorIdentity: ["W"],
  priceUsd: 8,
};
const DRAGON: ScryfallCard = {
  name: "Big Dragon",
  manaCost: "{6}{R}{R}",
  cmc: 8,
  typeLine: "Creature — Dragon",
  colors: ["R"],
  colorIdentity: ["R"],
  priceUsd: 2,
};
const HYBRID: ScryfallCard = {
  name: "Hybrid Thing",
  manaCost: "{W/U}{W/U}",
  cmc: 2,
  typeLine: "Enchantment",
  colors: ["W", "U"],
  colorIdentity: ["W", "U"],
};
const SOL_RING: ScryfallCard = {
  name: "Sol Ring",
  manaCost: "{1}",
  cmc: 1,
  typeLine: "Artifact",
  oracleText: "{T}: Add {C}{C}.",
  producedMana: ["C"],
  colorIdentity: [],
  priceUsd: 3,
};
// Off-color card for identity violation
const RED_BOLT: ScryfallCard = {
  name: "Lightning Bolt",
  manaCost: "{R}",
  cmc: 1,
  typeLine: "Instant",
  oracleText: "Lightning Bolt deals 3 damage to any target.",
  colors: ["R"],
  colorIdentity: ["R"],
  priceUsd: 1,
};
// Commander (mono-U)
const CMD_U: ScryfallCard = {
  name: "Blue Commander",
  typeLine: "Legendary Creature — Merfolk",
  cmc: 3,
  colorIdentity: ["U"],
};

describe("manaCurve", () => {
  it("buckets nonland cards by cmc and aggregates 7+", () => {
    const m = metaMap([LLANOWAR, COUNTERSPELL, WRATH, DRAGON, FOREST]);
    const d = deck([
      { name: "Llanowar Elves", count: 1 }, // cmc 1
      { name: "Counterspell", count: 2 }, // cmc 2 x2
      { name: "Wrath of God", count: 1 }, // cmc 4
      { name: "Big Dragon", count: 1 }, // cmc 8 -> 7+
      { name: "Forest", count: 10 }, // land, excluded
    ]);
    const curve = manaCurve(d, m);
    expect(curve).toHaveLength(8);
    expect(curve[0]).toMatchObject({ cmc: 0, label: "0", count: 0 });
    expect(curve[1].count).toBe(1);
    expect(curve[2].count).toBe(2);
    expect(curve[4].count).toBe(1);
    expect(curve[7]).toMatchObject({ cmc: 7, label: "7+", count: 1 });
    // lands excluded entirely; 1 + 2 + 1 + 1 = 5 nonland cards
    const total = curve.reduce((s, b) => s + b.count, 0);
    expect(total).toBe(5);
  });

  it("skips cards without metadata", () => {
    const m = metaMap([COUNTERSPELL]);
    const d = deck([
      { name: "Counterspell", count: 1 },
      { name: "Unknown Card", count: 3 },
    ]);
    const curve = manaCurve(d, m);
    expect(curve.reduce((s, b) => s + b.count, 0)).toBe(1);
  });
});

describe("typeBreakdown", () => {
  it("categorizes by primary type weighted by copies", () => {
    const m = metaMap([LLANOWAR, COUNTERSPELL, WRATH, FOREST, SOL_RING]);
    const d = deck([
      { name: "Llanowar Elves", count: 1 },
      { name: "Counterspell", count: 1 },
      { name: "Wrath of God", count: 1 },
      { name: "Forest", count: 5 },
      { name: "Sol Ring", count: 1 },
    ]);
    const tb = typeBreakdown(d, m);
    const map = Object.fromEntries(tb.map((t) => [t.type, t.count]));
    expect(map.Creature).toBe(1);
    expect(map.Instant).toBe(1);
    expect(map.Sorcery).toBe(1);
    expect(map.Land).toBe(5);
    expect(map.Artifact).toBe(1);
  });
});

describe("pipBalance", () => {
  it("counts colored pips from nonland manaCost and sources from producedMana", () => {
    const m = metaMap([COUNTERSPELL, FOREST, LLANOWAR]);
    const d = deck([
      { name: "Counterspell", count: 1 }, // {U}{U} -> 2 U pips
      { name: "Forest", count: 3 }, // source G x3 (land, no pips)
      { name: "Llanowar Elves", count: 1 }, // {G} 1 G pip, source G
    ]);
    const pb = pipBalance(d, m);
    const byColor = Object.fromEntries(pb.map((p) => [p.color, p]));
    expect(byColor.U.pips).toBe(2);
    expect(byColor.U.sources).toBe(0);
    expect(byColor.G.pips).toBe(1); // only Llanowar's cost
    expect(byColor.G.sources).toBe(4); // 3 forests + 1 elf
  });

  it("hybrid symbols count for each color they can pay", () => {
    const m = metaMap([HYBRID]);
    const d = deck([{ name: "Hybrid Thing", count: 1 }]); // {W/U}{W/U}
    const pb = pipBalance(d, m);
    const byColor = Object.fromEntries(pb.map((p) => [p.color, p]));
    expect(byColor.W.pips).toBe(2);
    expect(byColor.U.pips).toBe(2);
    expect(byColor.B.pips).toBe(0);
  });
});

describe("stats", () => {
  it("avgCmc excludes lands, sums price weighted by copies", () => {
    const m = metaMap([LLANOWAR, COUNTERSPELL, FOREST]);
    const d = deck([
      { name: "Llanowar Elves", count: 1 }, // cmc 1, $0.25
      { name: "Counterspell", count: 2 }, // cmc 2 x2, $1.5 x2
      { name: "Forest", count: 3 }, // land, no cmc contribution, no price
    ]);
    const s = stats(d, m);
    expect(s.lands).toBe(3);
    expect(s.nonlands).toBe(3);
    expect(s.totalCards).toBe(6);
    // avg = (1 + 2 + 2) / 3 = 1.666...
    expect(s.avgCmc).toBeCloseTo(5 / 3, 5);
    // price = 0.25 + 1.5*2 = 3.25
    expect(s.priceUsd).toBeCloseTo(3.25, 5);
  });
});

describe("colorIdentityViolations", () => {
  it("flags cards outside the commander color identity (subset logic)", () => {
    const m = metaMap([CMD_U, COUNTERSPELL, RED_BOLT, LLANOWAR]);
    const d = deck(
      [
        { name: "Counterspell", count: 1 }, // U — legal
        { name: "Lightning Bolt", count: 1 }, // R — illegal
        { name: "Llanowar Elves", count: 1 }, // G — illegal
      ],
      [{ name: "Blue Commander", count: 1 }],
    );
    const v = colorIdentityViolations(d, m);
    expect(v).toContain("Lightning Bolt");
    expect(v).toContain("Llanowar Elves");
    expect(v).not.toContain("Counterspell");
    expect(v).toHaveLength(2);
  });

  it("returns empty when no commanders present", () => {
    const m = metaMap([RED_BOLT]);
    const d = deck([{ name: "Lightning Bolt", count: 1 }]);
    expect(colorIdentityViolations(d, m)).toEqual([]);
  });
});

describe("singletonViolations", () => {
  it("flags count>1 nonbasics and ignores basic lands", () => {
    const d = deck([
      { name: "Forest", count: 10 }, // basic, ignored
      { name: "Island", count: 5 }, // basic, ignored
      { name: "Counterspell", count: 2 }, // violation
      { name: "Llanowar Elves", count: 1 }, // fine
    ]);
    const v = singletonViolations(d);
    expect(v.map((c) => c.name)).toEqual(["Counterspell"]);
  });
});
