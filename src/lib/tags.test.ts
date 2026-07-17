import { describe, it, expect } from "vitest";
import type { Deck, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import { classifyCard, summarizeTags } from "./tags";

function card(partial: Partial<ScryfallCard> & { name: string }): ScryfallCard {
  return partial;
}

describe("classifyCard", () => {
  it("tags simple 'Draw a card' as draw with drawCount 1", () => {
    const c = card({ name: "Opt", typeLine: "Instant", oracleText: "Draw a card." });
    const r = classifyCard(c);
    expect(r.tags).toContain("draw");
    expect(r.drawCount).toBe(1);
  });

  it("tags 'Draw two cards' with drawCount 2", () => {
    const c = card({ name: "Divination", typeLine: "Sorcery", oracleText: "Draw two cards." });
    const r = classifyCard(c);
    expect(r.tags).toContain("draw");
    expect(r.drawCount).toBe(2);
  });

  it("does NOT tag opponent draw as draw", () => {
    const c = card({
      name: "Mind Rot",
      typeLine: "Sorcery",
      oracleText: "Whenever an opponent draws a card, you lose 1 life.",
    });
    const r = classifyCard(c);
    expect(r.tags).not.toContain("draw");
    expect(r.drawCount).toBe(0);
  });

  it("tags 'Add {G}{G}' oracle as ramp", () => {
    const c = card({
      name: "Dark Ritual-ish",
      typeLine: "Instant",
      oracleText: "Add {G}{G}.",
    });
    const r = classifyCard(c);
    expect(r.tags).toContain("ramp");
  });

  it("tags 'search your library for a basic land' as ramp (and tutor)", () => {
    const c = card({
      name: "Rampant Growth",
      typeLine: "Sorcery",
      oracleText:
        "Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.",
    });
    const r = classifyCard(c);
    expect(r.tags).toContain("ramp");
    expect(r.tags).toContain("tutor");
  });

  it("tags mana-producing artifact as ramp", () => {
    const c = card({
      name: "Sol Ring",
      typeLine: "Artifact",
      oracleText: "{T}: Add {C}{C}.",
      producedMana: ["C"],
    });
    expect(classifyCard(c).tags).toContain("ramp");
  });

  it("tags 'Counter target spell' as counter", () => {
    const c = card({
      name: "Counterspell",
      typeLine: "Instant",
      oracleText: "Counter target spell.",
    });
    expect(classifyCard(c).tags).toContain("counter");
  });

  it("tags 'Destroy all creatures' as boardwipe (not single-target removal)", () => {
    const c = card({
      name: "Wrath of God",
      typeLine: "Sorcery",
      oracleText: "Destroy all creatures. They can't be regenerated.",
    });
    const r = classifyCard(c);
    expect(r.tags).toContain("boardwipe");
    expect(r.tags).not.toContain("removal");
  });

  it("tags 'Destroy target creature' as removal", () => {
    const c = card({
      name: "Murder",
      typeLine: "Instant",
      oracleText: "Destroy target creature.",
    });
    const r = classifyCard(c);
    expect(r.tags).toContain("removal");
    expect(r.tags).not.toContain("boardwipe");
  });

  it("tags 'deals 3 damage to any target' as removal", () => {
    const c = card({
      name: "Lightning Bolt",
      typeLine: "Instant",
      oracleText: "Lightning Bolt deals 3 damage to any target.",
    });
    expect(classifyCard(c).tags).toContain("removal");
  });

  it("tags graveyard return as recursion", () => {
    const c = card({
      name: "Raise Dead",
      typeLine: "Sorcery",
      oracleText: "Return target creature card from your graveyard to your hand.",
    });
    expect(classifyCard(c).tags).toContain("recursion");
  });

  it("tags a Land type as land", () => {
    const c = card({ name: "Forest", typeLine: "Basic Land — Forest", producedMana: ["G"] });
    const r = classifyCard(c);
    expect(r.tags).toContain("land");
    expect(r.tags).not.toContain("ramp"); // land is excluded from ramp
  });

  it("tags 'gains hexproof' grant as protection", () => {
    const c = card({
      name: "Mizzium Skin",
      typeLine: "Instant",
      oracleText: "Target creature you control gains hexproof until end of turn.",
    });
    expect(classifyCard(c).tags).toContain("protection");
  });

  it("tags an Indestructible keyword card as protection", () => {
    const c = card({
      name: "Darksteel Colossus",
      typeLine: "Artifact Creature — Golem",
      oracleText: "Trample",
      keywords: ["Indestructible", "Trample"],
    });
    expect(classifyCard(c).tags).toContain("protection");
  });

  it("tags \"can't be countered\" as protection", () => {
    const c = card({
      name: "Uncounterable Bolt",
      typeLine: "Instant",
      oracleText: "This spell can't be countered. Deals 3 damage to any target.",
    });
    expect(classifyCard(c).tags).toContain("protection");
  });

  it("does NOT tag a vanilla creature as protection", () => {
    const c = card({ name: "Grizzly Bears", typeLine: "Creature — Bear", oracleText: "" });
    expect(classifyCard(c).tags).not.toContain("protection");
  });

  it("does NOT tag Wrath of God ('can't be regenerated') as protection", () => {
    const c = card({
      name: "Wrath of God",
      typeLine: "Sorcery",
      oracleText: "Destroy all creatures. They can't be regenerated.",
    });
    const r = classifyCard(c);
    expect(r.tags).not.toContain("protection");
    expect(r.tags).toContain("boardwipe"); // regression: still a boardwipe
  });
});

describe("summarizeTags", () => {
  it("aggregates by tag weighted by copies and totals draw", () => {
    const opt = card({ name: "Opt", typeLine: "Instant", oracleText: "Draw a card." });
    const div = card({ name: "Divination", typeLine: "Sorcery", oracleText: "Draw two cards." });
    const cs = card({ name: "Counterspell", typeLine: "Instant", oracleText: "Counter target spell." });

    const meta = new Map<string, ScryfallCard>();
    for (const c of [opt, div, cs]) meta.set(normalizeName(c.name), c);

    const deck: Deck = {
      id: "d",
      name: "T",
      source: "manual",
      cards: [
        { name: "Opt", count: 2 }, // draw x2, drawCount 1 each -> 2
        { name: "Divination", count: 1 }, // draw x1, drawCount 2 -> 2
        { name: "Counterspell", count: 1 },
      ],
    };
    const s = summarizeTags(deck, meta);
    expect(s.byTag.draw.count).toBe(3); // 2 Opt + 1 Divination
    expect(s.byTag.draw.names).toEqual(["Opt", "Divination"]);
    expect(s.byTag.counter.count).toBe(1);
    expect(s.totalDraw).toBe(4); // 1*2 + 2*1
  });
});
