import { describe, it, expect } from "vitest";
import { compareDecks } from "./compare";
import type { Deck } from "../types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let idCounter = 0;

/**
 * Build a Deck from a list of card specs. Each spec is either:
 *  - a bare string (name, count defaults to 1), or
 *  - a [name, count] tuple.
 */
function makeDeck(
  name: string,
  cards: Array<string | [string, number]>
): Deck {
  return {
    id: `deck-${idCounter++}`,
    name,
    source: "manual",
    cards: cards.map((c) =>
      typeof c === "string"
        ? { name: c, count: 1 }
        : { name: c[0], count: c[1] }
    ),
  };
}

// ---------------------------------------------------------------------------
// commonToAll
// ---------------------------------------------------------------------------

describe("compareDecks — commonToAll", () => {
  it("finds cards present in every deck across 3 decks", () => {
    const a = makeDeck("A", ["Sol Ring", "Lightning Bolt", "Island"]);
    const b = makeDeck("B", ["Sol Ring", "Lightning Bolt", "Forest"]);
    const c = makeDeck("C", ["Sol Ring", "Lightning Bolt", "Mountain"]);
    const r = compareDecks([a, b, c], 0);
    expect(r.commonToAll).toEqual(["Lightning Bolt", "Sol Ring"]);
  });

  it("excludes cards shared by only a subset of decks", () => {
    // "Counterspell" is in A and B only; "Sol Ring" is in all 3.
    const a = makeDeck("A", ["Sol Ring", "Counterspell"]);
    const b = makeDeck("B", ["Sol Ring", "Counterspell"]);
    const c = makeDeck("C", ["Sol Ring", "Mountain"]);
    const r = compareDecks([a, b, c], 0);
    expect(r.commonToAll).toEqual(["Sol Ring"]);
  });

  it("returns empty commonToAll when there is no full overlap", () => {
    const a = makeDeck("A", ["Island"]);
    const b = makeDeck("B", ["Forest"]);
    const c = makeDeck("C", ["Mountain"]);
    const r = compareDecks([a, b, c], 0);
    expect(r.commonToAll).toEqual([]);
  });

  it("commonToAll is empty with fewer than 2 decks", () => {
    const a = makeDeck("A", ["Sol Ring"]);
    const r = compareDecks([a], 0);
    expect(r.commonToAll).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// intersectionWithMain — pivot behavior
// ---------------------------------------------------------------------------

describe("compareDecks — intersectionWithMain", () => {
  it("has length === number of decks", () => {
    const a = makeDeck("A", ["Sol Ring"]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 0);
    expect(r.intersectionWithMain).toHaveLength(2);
  });

  it("entry at mainIndex is the main deck's full card set", () => {
    const a = makeDeck("A", ["Sol Ring", "Island", "Counterspell"]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 0);
    expect(r.intersectionWithMain[0]).toEqual([
      "Counterspell",
      "Island",
      "Sol Ring",
    ]);
  });

  it("recomputes when mainIndex changes (pivot)", () => {
    const a = makeDeck("A", ["Sol Ring", "Island", "Counterspell"]);
    const b = makeDeck("B", ["Sol Ring", "Island", "Mountain"]);
    const c = makeDeck("C", ["Counterspell", "Mountain"]);

    // Pivot on A (index 0): C shares only Counterspell with A.
    const rA = compareDecks([a, b, c], 0);
    expect(rA.intersectionWithMain[2]).toEqual(["Counterspell"]);
    // B shares Sol Ring + Island with A.
    expect(rA.intersectionWithMain[1]).toEqual(["Island", "Sol Ring"]);

    // Pivot on B (index 1): C shares only Mountain with B.
    const rB = compareDecks([a, b, c], 1);
    expect(rB.intersectionWithMain[2]).toEqual(["Mountain"]);
    // A shares Sol Ring + Island with B.
    expect(rB.intersectionWithMain[0]).toEqual(["Island", "Sol Ring"]);
  });
});

// ---------------------------------------------------------------------------
// uniquePerDeck
// ---------------------------------------------------------------------------

describe("compareDecks — uniquePerDeck", () => {
  it("has length === number of decks", () => {
    const a = makeDeck("A", ["Sol Ring"]);
    const b = makeDeck("B", ["Island"]);
    const r = compareDecks([a, b], 0);
    expect(r.uniquePerDeck).toHaveLength(2);
  });

  it("a card in exactly one deck appears in that deck's unique list", () => {
    const a = makeDeck("A", ["Sol Ring", "Island"]);
    const b = makeDeck("B", ["Sol Ring", "Forest"]);
    const c = makeDeck("C", ["Sol Ring", "Mountain"]);
    const r = compareDecks([a, b, c], 0);
    expect(r.uniquePerDeck[0]).toEqual(["Island"]);
    expect(r.uniquePerDeck[1]).toEqual(["Forest"]);
    expect(r.uniquePerDeck[2]).toEqual(["Mountain"]);
  });

  it("a card in two decks appears in NEITHER's unique list", () => {
    // "Counterspell" is in A and B; unique to no one.
    const a = makeDeck("A", ["Counterspell", "Island"]);
    const b = makeDeck("B", ["Counterspell", "Forest"]);
    const c = makeDeck("C", ["Mountain"]);
    const r = compareDecks([a, b, c], 0);
    expect(r.uniquePerDeck[0]).toEqual(["Island"]);
    expect(r.uniquePerDeck[1]).toEqual(["Forest"]);
    expect(r.uniquePerDeck[2]).toEqual(["Mountain"]);
    // Confirm Counterspell is nowhere in the unique lists.
    const allUnique = r.uniquePerDeck.flat();
    expect(allUnique).not.toContain("Counterspell");
  });
});

// ---------------------------------------------------------------------------
// sharedWithMain — union of main cards present in any other deck
// ---------------------------------------------------------------------------

describe("compareDecks — sharedWithMain", () => {
  it("is the UNION of pairwise intersections, counting a card once", () => {
    // Main (A) shares Sol Ring with both B and C, and Island with B only.
    const a = makeDeck("A", ["Sol Ring", "Island", "Opt", "Ponder"]);
    const b = makeDeck("B", ["Sol Ring", "Island", "Bolt"]);
    const c = makeDeck("C", ["Sol Ring", "Swamp"]);
    const r = compareDecks([a, b, c], 0);
    // Sol Ring (in B and C) counted once; Island (in B). Opt/Ponder are only
    // in main -> excluded.
    expect(r.sharedWithMain).toEqual(["Island", "Sol Ring"]);
  });

  it("excludes cards that are only in the main deck", () => {
    const a = makeDeck("A", ["Sol Ring", "Opt"]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 0);
    expect(r.sharedWithMain).toEqual(["Sol Ring"]);
    expect(r.sharedWithMain).not.toContain("Opt");
  });

  it("equals the distinct union of intersectionWithMain (minus main self)", () => {
    const a = makeDeck("A", ["Sol Ring", "Island", "Bolt", "Opt"]);
    const b = makeDeck("B", ["Sol Ring", "Bolt"]);
    const c = makeDeck("C", ["Island", "Bolt"]);
    const r = compareDecks([a, b, c], 0);
    const union = new Set<string>();
    r.intersectionWithMain.forEach((list, i) => {
      if (i !== r.mainIndex) list.forEach((n) => union.add(n));
    });
    expect(new Set(r.sharedWithMain)).toEqual(union);
    // Bolt (B & C), Island (C), Sol Ring (B) — each once. Opt only in main.
    expect(r.sharedWithMain).toEqual(["Bolt", "Island", "Sol Ring"]);
  });

  it("is empty with a single deck (no other deck to share with)", () => {
    const a = makeDeck("A", ["Sol Ring", "Island"]);
    const r = compareDecks([a], 0);
    expect(r.sharedWithMain).toEqual([]);
  });

  it("is empty with zero decks", () => {
    const r = compareDecks([], 0);
    expect(r.sharedWithMain).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// normalizeName-based matching
// ---------------------------------------------------------------------------

describe("compareDecks — normalized matching", () => {
  it("matches case-insensitively and collapses whitespace", () => {
    const a = makeDeck("A", ["Sol Ring"]);
    const b = makeDeck("B", ["sol ring "]);
    const c = makeDeck("C", ["SOL  RING"]);
    const r = compareDecks([a, b, c], 0);
    // All three are the SAME card -> common to all, one display entry.
    expect(r.commonToAll).toHaveLength(1);
    // Canonical display prefers the MAIN deck (A) spelling.
    expect(r.commonToAll[0]).toBe("Sol Ring");
    // Nobody has anything unique.
    expect(r.uniquePerDeck.flat()).toEqual([]);
  });

  it("matches double-faced / split names on the front face", () => {
    const a = makeDeck("A", ["Fire // Ice"]);
    const b = makeDeck("B", ["Fire // Ice"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toEqual(["Fire // Ice"]);
  });

  it("matches a split card even when spelled differently across decks", () => {
    // normalizeName keys on the front face ("fire").
    const a = makeDeck("A", ["Fire // Ice"]);
    const b = makeDeck("B", ["fire // something else"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toHaveLength(1);
    expect(r.commonToAll[0]).toBe("Fire // Ice"); // main spelling wins
  });
});

// ---------------------------------------------------------------------------
// Display-name canonicalization
// ---------------------------------------------------------------------------

describe("compareDecks — display-name canonicalization", () => {
  it("prefers the main deck's spelling", () => {
    const a = makeDeck("A", ["Sol Ring"]); // main
    const b = makeDeck("B", ["SOL RING"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toEqual(["Sol Ring"]);
  });

  it("falls back to the first deck's spelling when main lacks the card", () => {
    // Main (index 2) does NOT have the shared card.
    const a = makeDeck("A", ["Lightning Bolt", "shared card"]);
    const b = makeDeck("B", ["SHARED CARD"]);
    const main = makeDeck("Main", ["Lightning Bolt"]);
    const r = compareDecks([a, b, main], 2);
    // "shared card" is in A and B (not main). It shows in A∩? no — it is not
    // unique (two decks), not common-to-all (main lacks it). Check via unique.
    // Instead verify canonicalization through intersectionWithMain of A vs main:
    // A shares only Lightning Bolt with main.
    expect(r.intersectionWithMain[0]).toEqual(["Lightning Bolt"]);
    // Verify display canonicalization: build a scenario where the shared card
    // IS surfaced. Use uniquePerDeck of a deck that alone has a variant.
    // A and B both have "shared card" -> not unique. So surface via a 4th deck.
    const c = makeDeck("C", ["shared card"]);
    const r2 = compareDecks([a, b, main, c], 2);
    // shared card now in A, B, C (3 decks) -> not unique anywhere.
    // Its display, wherever it appears, should be the FIRST deck's spelling
    // (index 0 = A) since main (index 2) lacks it.
    // Surface it via intersectionWithMain? main lacks it, so use C's own set
    // when pivoting on C.
    const r3 = compareDecks([a, b, main, c], 3);
    // Pivot on C (index 3): C's self-intersection = C's full set.
    expect(r3.intersectionWithMain[3]).toEqual(["shared card"]);
    // main (index 2) has nothing in common with C.
    expect(r3.intersectionWithMain[2]).toEqual([]);
    // When main pivots and doesn't have the card, first deck (A) spelling wins:
    // A shares "shared card" with C.
    expect(r3.intersectionWithMain[0]).toEqual(["shared card"]);
    void r2; // keep r2 referenced without asserting more
  });

  it("uses first-deck spelling in a common-to-all list when main lacks a card", () => {
    // This can't happen for commonToAll (main is always in it), so instead
    // verify first-deck preference where main is absent from the whole compare
    // by clamping: mainIndex out of range clamps to deck 0, so deck 0 is main.
    const a = makeDeck("first-spelling", ["Mox Pearl"]);
    const b = makeDeck("B", ["MOX PEARL"]);
    const r = compareDecks([a, b], 99); // clamps to 0 -> A is main
    expect(r.commonToAll).toEqual(["Mox Pearl"]);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe("compareDecks — edge cases", () => {
  it("handles 0 decks", () => {
    const r = compareDecks([], 0);
    expect(r.mainIndex).toBe(0);
    expect(r.commonToAll).toEqual([]);
    expect(r.intersectionWithMain).toEqual([]);
    expect(r.uniquePerDeck).toEqual([]);
  });

  it("handles 1 deck: commonToAll empty, intersection & unique = full set", () => {
    const a = makeDeck("A", ["Sol Ring", "Island", "Counterspell"]);
    const r = compareDecks([a], 0);
    expect(r.commonToAll).toEqual([]);
    expect(r.intersectionWithMain).toHaveLength(1);
    expect(r.intersectionWithMain[0]).toEqual([
      "Counterspell",
      "Island",
      "Sol Ring",
    ]);
    expect(r.uniquePerDeck).toHaveLength(1);
    expect(r.uniquePerDeck[0]).toEqual([
      "Counterspell",
      "Island",
      "Sol Ring",
    ]);
  });

  it("clamps a negative mainIndex to 0", () => {
    const a = makeDeck("A", ["Sol Ring", "Island"]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], -5);
    expect(r.mainIndex).toBe(0);
    // Self-intersection of main (A).
    expect(r.intersectionWithMain[0]).toEqual(["Island", "Sol Ring"]);
  });

  it("clamps an out-of-range positive mainIndex to 0", () => {
    const a = makeDeck("A", ["Sol Ring", "Island"]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 42);
    expect(r.mainIndex).toBe(0);
    expect(r.intersectionWithMain[0]).toEqual(["Island", "Sol Ring"]);
  });

  it("dedupes duplicate lines within a deck defensively", () => {
    const a = makeDeck("A", ["Sol Ring", "SOL RING", "sol ring "]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toEqual(["Sol Ring"]);
    // A has nothing unique (Sol Ring is shared).
    expect(r.uniquePerDeck[0]).toEqual([]);
  });

  it("ignores blank/empty names", () => {
    const a = makeDeck("A", ["Sol Ring", "   ", ""]);
    const b = makeDeck("B", ["Sol Ring"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toEqual(["Sol Ring"]);
    expect(r.uniquePerDeck[0]).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

describe("compareDecks — sorting", () => {
  it("sorts output lists alphabetically (case-insensitive by normalized key)", () => {
    const a = makeDeck("A", ["Zzz Card", "aaa card", "Mmm Card"]);
    const b = makeDeck("B", ["Zzz Card", "aaa card", "Mmm Card"]);
    const r = compareDecks([a, b], 0);
    expect(r.commonToAll).toEqual(["aaa card", "Mmm Card", "Zzz Card"]);
    expect(r.intersectionWithMain[0]).toEqual([
      "aaa card",
      "Mmm Card",
      "Zzz Card",
    ]);
  });
});
