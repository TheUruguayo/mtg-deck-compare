// Parser for pasted MTG decklists (Arena / MTGO / plain text) into a Deck.
// The comparison engine keys cards via normalizeName, so here we only keep the
// human-friendly display name and let the count arithmetic happen per-name.

import type { Deck, DeckCard } from "../types";
import { normalizeName } from "./normalize";

/** Generate a stable client-side id, with a fallback for older runtimes. */
function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Fallback: good-enough unique id for a client-side deck.
  return `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// Lines that act as section headers and should be skipped entirely.
const SECTION_HEADERS = new Set([
  "deck",
  "commander",
  "sideboard",
  "maybeboard",
  "companion",
]);

// After one of these lines, the rest of the list is not mainboard.
const STOP_SECTIONS = new Set(["sideboard", "maybeboard"]);

// Matches an optional leading count ("1", "1x", "10x") then the card name.
// Group 1 = count (optional), group 2 = the remainder (card name + suffix).
const COUNT_RE = /^(\d+)\s*[xX]?\s+(.+)$/;

// Matches a trailing Arena/MTGO set + collector suffix, e.g. " (C21) 263"
// or just " (C21)". Anchored to end of string.
const SET_SUFFIX_RE = /\s*\([A-Za-z0-9]{2,6}\)(?:\s+\S+)?\s*$/;

/**
 * Parse raw decklist text into DeckCard[] (mainboard only), merging duplicates.
 * Exported for reuse/testing by callers.
 */
export function parseCardLines(text: string): DeckCard[] {
  // Preserve insertion order while merging duplicates by normalized key.
  const order: string[] = [];
  const byKey = new Map<string, DeckCard>();

  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();

    // Skip blank lines and comments.
    if (line === "") continue;
    if (line.startsWith("#") || line.startsWith("//")) continue;

    const lower = line.toLowerCase();

    // Stop reading once we hit a sideboard/maybeboard section header:
    // everything after it is out of the mainboard.
    if (STOP_SECTIONS.has(lower)) break;

    // Skip pure section headers ("Deck", "Commander", "Companion", ...).
    if (SECTION_HEADERS.has(lower)) continue;

    // Extract count + name.
    let count = 1;
    let namePart = line;
    const m = COUNT_RE.exec(line);
    if (m) {
      count = parseInt(m[1], 10);
      namePart = m[2];
    }

    // Strip a trailing "(SET) NUM" / "(SET)" Arena/MTGO collector suffix.
    const name = namePart.replace(SET_SUFFIX_RE, "").trim();
    if (name === "") continue;
    if (!Number.isFinite(count) || count < 1) count = 1;

    const key = normalizeName(name);
    const existing = byKey.get(key);
    if (existing) {
      existing.count += count;
    } else {
      byKey.set(key, { name, count });
      order.push(key);
    }
  }

  return order.map((key) => byKey.get(key)!);
}

/**
 * Parse a pasted decklist into a Deck (source "manual").
 * @param text raw decklist text
 * @param name optional deck title; defaults to a generated label
 */
export function parseDecklist(text: string, name?: string): Deck {
  const cards = parseCardLines(text);
  return {
    id: makeId(),
    name: name?.trim() || "Mazo pegado",
    source: "manual",
    cards,
  };
}
