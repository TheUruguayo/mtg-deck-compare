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

// Trailing Moxfield/Arena commander marker, e.g. "1 Baylen ... *CMDR*".
const CMDR_MARKER_RE = /\*CMDR\*\s*$/i;

/** Accumulate a parsed card line into an ordered, dedup-by-key list. */
function pushCard(
  order: string[],
  byKey: Map<string, DeckCard>,
  name: string,
  count: number,
): void {
  const key = normalizeName(name);
  if (key === "") return;
  const existing = byKey.get(key);
  if (existing) existing.count += count;
  else {
    byKey.set(key, { name, count });
    order.push(key);
  }
}

/** Parsed boards from a decklist. */
export interface ParsedBoards {
  mainboard: DeckCard[];
  commanders: DeckCard[];
}

/**
 * Parse raw decklist text into mainboard + commanders, merging duplicates.
 * Section-aware: a "Commander" header routes following lines to the command
 * zone; "Sideboard"/"Maybeboard" stop parsing. A trailing "*CMDR*" marker on a
 * line also routes that card to the command zone.
 */
export function parseBoards(text: string): ParsedBoards {
  const mainOrder: string[] = [];
  const mainByKey = new Map<string, DeckCard>();
  const cmdrOrder: string[] = [];
  const cmdrByKey = new Map<string, DeckCard>();

  let section: "main" | "commander" = "main";

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    if (line.startsWith("#") || line.startsWith("//")) continue;

    const lower = line.toLowerCase();
    if (STOP_SECTIONS.has(lower)) break;
    if (lower === "commander") {
      section = "commander";
      continue;
    }
    if (lower === "deck" || lower === "companion") {
      section = "main";
      continue;
    }
    if (SECTION_HEADERS.has(lower)) continue;

    // A per-line *CMDR* marker forces the command zone regardless of section.
    const isMarkedCmdr = CMDR_MARKER_RE.test(line);
    const cleaned = line.replace(CMDR_MARKER_RE, "").trim();

    let count = 1;
    let namePart = cleaned;
    const m = COUNT_RE.exec(cleaned);
    if (m) {
      count = parseInt(m[1], 10);
      namePart = m[2];
    }
    const name = namePart.replace(SET_SUFFIX_RE, "").trim();
    if (name === "") continue;
    if (!Number.isFinite(count) || count < 1) count = 1;

    if (section === "commander" || isMarkedCmdr) {
      pushCard(cmdrOrder, cmdrByKey, name, count);
    } else {
      pushCard(mainOrder, mainByKey, name, count);
    }
  }

  return {
    mainboard: mainOrder.map((k) => mainByKey.get(k)!),
    commanders: cmdrOrder.map((k) => cmdrByKey.get(k)!),
  };
}

/**
 * Parse raw decklist text into DeckCard[] (mainboard only), merging duplicates.
 * Kept for backward compatibility.
 */
export function parseCardLines(text: string): DeckCard[] {
  return parseBoards(text).mainboard;
}

/**
 * Parse a pasted decklist into a Deck (source "manual").
 * @param text raw decklist text
 * @param name optional deck title; defaults to a generated label
 */
export function parseDecklist(text: string, name?: string): Deck {
  const { mainboard, commanders } = parseBoards(text);
  return {
    id: makeId(),
    name: name?.trim() || "Mazo pegado",
    source: "manual",
    cards: mainboard,
    commanders,
  };
}
