// ============================================================================
// SHARED CONTRACT — do not change signatures without updating all modules.
// This file is authored by the integrator. Swarm agents READ it and conform.
// ============================================================================

/** A single card line within a deck (name + how many copies). */
export interface DeckCard {
  /** Canonical card name as it should be matched across decks. */
  name: string;
  /** Number of copies in the deck (>= 1). */
  count: number;
}

/** A parsed deck, from either a Moxfield link or a pasted list. */
export interface Deck {
  /** Stable client-side id (uuid-ish). */
  id: string;
  /** Human name (deck title from Moxfield, or user-provided/generated). */
  name: string;
  /** Where the deck came from. */
  source: "moxfield" | "manual";
  /** Original Moxfield URL, if any. */
  url?: string;
  /** Mainboard cards. Sideboard/maybeboard are excluded by parsers. */
  cards: DeckCard[];
  /**
   * Commander(s) / command-zone cards (EDH). Excluded from `cards`. Used by the
   * simulator (command zone, not shuffled into the library) and by Commander
   * validation (color identity). Empty/absent for non-EDH decks.
   */
  commanders?: DeckCard[];
}

/** Enriched card metadata fetched from Scryfall (for display + analysis). */
export interface ScryfallCard {
  /** Canonical Scryfall name (matches DeckCard.name after normalization). */
  name: string;
  /** Small/normal image URL for a card face, if available. */
  imageUrl?: string;
  /** Mana cost string, e.g. "{2}{U}{U}" (front face for DFCs). */
  manaCost?: string;
  /** Converted mana cost / mana value (number). */
  cmc?: number;
  /** Type line, e.g. "Creature — Elf Druid". */
  typeLine?: string;
  /** Oracle rules text (joined across faces). Used for tag heuristics. */
  oracleText?: string;
  /** Evergreen/ability keywords from Scryfall, e.g. ["Flying","Trample"]. */
  keywords?: string[];
  /** Mana this card can produce, e.g. ["G","U"] or ["C"]. Empty if none. */
  producedMana?: string[];
  /** Card colors (of the spell), e.g. ["U"]. */
  colors?: string[];
  /** Color identity letters, e.g. ["U","G"]. */
  colorIdentity?: string[];
  /** USD price (non-foil) as a number, if known. */
  priceUsd?: number;
  /** Rarity, e.g. "rare". */
  rarity?: string;
  /** Scryfall layout, e.g. "normal", "transform", "modal_dfc". */
  layout?: string;
  /** Scryfall page URL. */
  scryfallUri?: string;
}

// ---------------------------------------------------------------------------
// Comparison engine output (src/lib/compare.ts)
// ---------------------------------------------------------------------------

/**
 * Result of comparing N decks against a designated MAIN deck.
 * All card lists are arrays of canonical card names (sorted alphabetically),
 * NOT DeckCard, so the UI can look up metadata from the Scryfall map itself.
 */
export interface ComparisonResult {
  /** Index (into the ordered decks array) of the main deck. */
  mainIndex: number;

  /**
   * Cards present in EVERY deck (main included). This is the "common to all"
   * group the user asked for.
   */
  commonToAll: string[];

  /**
   * For each deck by index, the intersection of that deck with the MAIN deck.
   * The entry at `mainIndex` is the main deck's own card set (self-intersection)
   * and callers typically skip it. Length === number of decks.
   */
  intersectionWithMain: string[][];

  /**
   * For each deck by index, the cards that are UNIQUE to that deck — present
   * in it and in NO other deck. Length === number of decks.
   */
  uniquePerDeck: string[][];

  /**
   * The UNION of all main-deck cards that also appear in at least one OTHER
   * deck. I.e. the distinct cards of the main deck the user "already has"
   * spread across the other decks — NOT the sum of pairwise intersections
   * (a card shared with several decks is counted once). Sorted alphabetically.
   */
  sharedWithMain: string[];
}
