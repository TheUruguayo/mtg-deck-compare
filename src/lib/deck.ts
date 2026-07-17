// Deck helpers shared by the analysis tools (simulator, probability, curve).
// The command zone (commanders) is NEVER part of the shuffled library.

import type { Deck, DeckCard, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";

/** One physical copy of a card sitting in the library (for shuffling/drawing). */
export interface LibraryCard {
  /** Display name (original spelling from the deck). */
  name: string;
  /** normalizeName(name) — the key to look up Scryfall metadata. */
  key: string;
}

/**
 * Expand a deck's mainboard into one LibraryCard per copy (command zone
 * excluded). This is the array you shuffle and draw from.
 */
export function expandLibrary(deck: Deck): LibraryCard[] {
  const out: LibraryCard[] = [];
  for (const card of deck.cards) {
    const key = normalizeName(card.name);
    if (key === "") continue;
    const n = Number.isFinite(card.count) && card.count > 0 ? card.count : 1;
    for (let i = 0; i < n; i++) out.push({ name: card.name, key });
  }
  return out;
}

/** Total number of cards in the library (sum of counts, command zone excluded). */
export function librarySize(deck: Deck): number {
  return deck.cards.reduce(
    (sum, c) => sum + (Number.isFinite(c.count) && c.count > 0 ? c.count : 1),
    0,
  );
}

/** Number of copies of a given card (by normalized key) in the mainboard. */
export function copiesOf(deck: Deck, key: string): number {
  let n = 0;
  for (const c of deck.cards) {
    if (normalizeName(c.name) === key) {
      n += Number.isFinite(c.count) && c.count > 0 ? c.count : 1;
    }
  }
  return n;
}

/** Look up Scryfall metadata for a card name via the shared normalized key. */
export function cardMeta(
  name: string,
  meta: Map<string, ScryfallCard>,
): ScryfallCard | undefined {
  return meta.get(normalizeName(name));
}

/** True if the card's type line marks it as a land. */
export function isLand(card: ScryfallCard | undefined): boolean {
  return !!card?.typeLine && /\bland\b/i.test(card.typeLine);
}

/** The mainboard as DeckCard[] (with counts), for pickers/UI. */
export function mainboard(deck: Deck): DeckCard[] {
  return deck.cards;
}

/** Broad card categories for filtering pickers. */
export type PrimaryType =
  | "Creature"
  | "Instant"
  | "Sorcery"
  | "Artifact"
  | "Enchantment"
  | "Planeswalker"
  | "Battle"
  | "Land"
  | "Other";

/**
 * Primary type of a card from its type line. Order matters: a "Legendary
 * Artifact Creature" counts as Creature, an "Artifact Land" as Land, etc.
 */
export function primaryType(card: ScryfallCard | undefined): PrimaryType {
  const t = card?.typeLine ?? "";
  if (/\bland\b/i.test(t)) return "Land";
  if (/\bcreature\b/i.test(t)) return "Creature";
  if (/\bplaneswalker\b/i.test(t)) return "Planeswalker";
  if (/\bbattle\b/i.test(t)) return "Battle";
  if (/\binstant\b/i.test(t)) return "Instant";
  if (/\bsorcery\b/i.test(t)) return "Sorcery";
  if (/\bartifact\b/i.test(t)) return "Artifact";
  if (/\benchantment\b/i.test(t)) return "Enchantment";
  return "Other";
}

