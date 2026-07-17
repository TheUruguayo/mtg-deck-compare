// Persist the loaded decks in localStorage so they survive a page reload.
// Only the decks (names, cards, commanders, source) are stored — Scryfall
// metadata has its own cache (scry2:) and is re-resolved on load.

import type { Deck } from "../types";

const DECKS_KEY = "mtgcompare:decks:v1";

/** Load previously saved decks, or [] if none / unreadable. */
export function loadDecks(): Deck[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(DECKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Light validation: keep only objects that look like decks.
    return parsed.filter(
      (d): d is Deck =>
        d && typeof d.id === "string" && Array.isArray(d.cards),
    );
  } catch {
    return [];
  }
}

/** Save the current decks (best-effort; ignores quota/serialization errors). */
export function saveDecks(decks: Deck[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DECKS_KEY, JSON.stringify(decks));
  } catch {
    // Storage full/unavailable — non-fatal.
  }
}
