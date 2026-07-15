// ============================================================================
// COMPARISON ENGINE — pure set-math over decks of Magic: The Gathering cards.
//
// Cards are matched by their NORMALIZED name (see normalize.ts). Copy counts are
// irrelevant for membership: a card is either present in a deck or not. Output
// lists carry DISPLAY names (original casing), canonicalized deterministically,
// and are sorted alphabetically by their normalized key for stable rendering.
//
// This module is pure: no I/O, no React, no side effects.
// ============================================================================

import type { Deck, ComparisonResult } from "../types";
import { normalizeName } from "./normalize";

/**
 * Per-deck presence data, precomputed once so the set operations below are all
 * O(1) membership checks.
 */
interface DeckPresence {
  /** Set of normalized keys present in this deck (deduped). */
  keys: Set<string>;
  /** normalized key -> display name (first spelling seen within the deck). */
  display: Map<string, string>;
}

/**
 * Build presence info for a single deck. Dedupes by normalized key defensively
 * (upstream is expected to merge duplicate lines, but we do not rely on it).
 */
function buildPresence(deck: Deck): DeckPresence {
  const keys = new Set<string>();
  const display = new Map<string, string>();
  for (const card of deck.cards) {
    const key = normalizeName(card.name);
    if (key === "") continue; // ignore empty/blank names
    keys.add(key);
    // Keep the FIRST spelling encountered within this deck for its own display.
    if (!display.has(key)) {
      display.set(key, card.name);
    }
  }
  return { keys, display };
}

/**
 * Resolve the canonical DISPLAY name for a normalized key.
 * Preference order: the MAIN deck's spelling if it has the card, otherwise the
 * first deck (by index) that has it. Falls back to the key itself (should not
 * happen, since a key only exists because some deck contributed it).
 */
function canonicalDisplay(
  key: string,
  presences: DeckPresence[],
  mainIndex: number
): string {
  const main = presences[mainIndex];
  if (main && main.display.has(key)) {
    return main.display.get(key) as string;
  }
  for (const p of presences) {
    if (p.display.has(key)) {
      return p.display.get(key) as string;
    }
  }
  return key;
}

/**
 * Turn a set of normalized keys into a sorted array of canonical display names.
 * Sort is case-insensitive by the normalized key for deterministic ordering.
 */
function toSortedDisplayList(
  keys: Iterable<string>,
  presences: DeckPresence[],
  mainIndex: number
): string[] {
  const arr = [...keys];
  arr.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)); // keys are already normalized
  return arr.map((key) => canonicalDisplay(key, presences, mainIndex));
}

/**
 * Compare N decks against a designated MAIN deck.
 *
 * @param decks     Ordered list of decks. Output arrays are indexed the same.
 * @param mainIndex Index of the main deck; clamped into range (0 if invalid).
 */
export function compareDecks(decks: Deck[], mainIndex: number): ComparisonResult {
  // --- Edge case: no decks -------------------------------------------------
  if (decks.length === 0) {
    return {
      mainIndex,
      commonToAll: [],
      intersectionWithMain: [],
      uniquePerDeck: [],
      sharedWithMain: [],
    };
  }

  // Clamp mainIndex into [0, decks.length - 1]. Out-of-range -> 0.
  const safeMain =
    mainIndex >= 0 && mainIndex < decks.length ? mainIndex : 0;

  // Precompute presence for every deck once.
  const presences = decks.map(buildPresence);

  // --- commonToAll: keys present in EVERY deck -----------------------------
  // Only meaningful with >= 2 decks. With < 2 decks return [].
  const commonKeys = new Set<string>();
  if (decks.length >= 2) {
    // Start from the (arbitrary) first deck's keys and intersect the rest.
    for (const key of presences[0].keys) {
      let inAll = true;
      for (let i = 1; i < presences.length; i++) {
        if (!presences[i].keys.has(key)) {
          inAll = false;
          break;
        }
      }
      if (inAll) commonKeys.add(key);
    }
  }

  // --- intersectionWithMain: for each deck i, keys in BOTH i and main ------
  // Entry at safeMain = the main deck's full key set (self-intersection).
  const mainKeys = presences[safeMain].keys;
  const intersectionWithMain: string[][] = presences.map((p) => {
    const inter = new Set<string>();
    for (const key of p.keys) {
      if (mainKeys.has(key)) inter.add(key);
    }
    return toSortedDisplayList(inter, presences, safeMain);
  });

  // --- uniquePerDeck: for each deck i, keys present ONLY in deck i ----------
  // Build a global count of how many decks contain each key.
  const keyDeckCount = new Map<string, number>();
  for (const p of presences) {
    for (const key of p.keys) {
      keyDeckCount.set(key, (keyDeckCount.get(key) ?? 0) + 1);
    }
  }
  const uniquePerDeck: string[][] = presences.map((p) => {
    const uniq = new Set<string>();
    for (const key of p.keys) {
      if (keyDeckCount.get(key) === 1) uniq.add(key);
    }
    return toSortedDisplayList(uniq, presences, safeMain);
  });

  // --- sharedWithMain: main keys present in AT LEAST ONE other deck ---------
  // A main card is "already covered" if some other deck also has it, i.e. its
  // global deck count is >= 2 (main + at least one more). This is the UNION of
  // the pairwise intersections, so a card shared with several decks counts once.
  const sharedKeys = new Set<string>();
  for (const key of mainKeys) {
    if ((keyDeckCount.get(key) ?? 0) >= 2) sharedKeys.add(key);
  }

  return {
    mainIndex: safeMain,
    commonToAll: toSortedDisplayList(commonKeys, presences, safeMain),
    intersectionWithMain,
    uniquePerDeck,
    sharedWithMain: toSortedDisplayList(sharedKeys, presences, safeMain),
  };
}
