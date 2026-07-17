// Composition analysis engine — mana curve, type breakdown, pip/source balance,
// deck stats, and Commander (EDH) legality checks. Pure functions; everything is
// weighted by copies (DeckCard.count) via copiesOf / the deck's own card list.

import type { Deck, DeckCard, ScryfallCard } from "../types";
import { cardMeta, isLand } from "./deck";
import { normalizeName } from "./normalize";

export type ColorLetter = "W" | "U" | "B" | "R" | "G";
const WUBRG: ColorLetter[] = ["W", "U", "B", "R", "G"];

/** Basic land names (any color-identity, incl. Wastes). Singleton-exempt. */
const BASIC_LANDS = new Set([
  "plains",
  "island",
  "swamp",
  "mountain",
  "forest",
  "wastes",
]);

/** Effective copy count for a deck line (>=1, guards against bad data). */
function copies(card: DeckCard): number {
  return Number.isFinite(card.count) && card.count > 0 ? card.count : 1;
}

// ---------------------------------------------------------------------------
// Mana curve
// ---------------------------------------------------------------------------

export interface CurveBucket {
  /** Integer bucket value: 0,1,2,3,4,5,6 or 7 (the 7 bucket aggregates 7+). */
  cmc: number;
  /** Display label, e.g. "0", "3", "7+". */
  label: string;
  /** Number of nonland cards (weighted by copies) in this bucket. */
  count: number;
}

/**
 * Nonland cards bucketed by integer mana value: 0,1,2,3,4,5,6,7+.
 * Lands are excluded. Cards without metadata are SKIPPED entirely (we cannot
 * know their cmc, so counting them as 0 would distort the curve). Cards with
 * metadata but an undefined cmc are treated as cmc 0.
 */
export function manaCurve(deck: Deck, meta: Map<string, ScryfallCard>): CurveBucket[] {
  const buckets: CurveBucket[] = [];
  for (let i = 0; i <= 7; i++) {
    buckets.push({ cmc: i, label: i === 7 ? "7+" : String(i), count: 0 });
  }
  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue; // unknown metadata: skip
    if (isLand(card)) continue;
    const cmc = Number.isFinite(card.cmc) ? Math.floor(card.cmc as number) : 0;
    const idx = cmc >= 7 ? 7 : Math.max(0, cmc);
    buckets[idx].count += copies(line);
  }
  return buckets;
}

// ---------------------------------------------------------------------------
// Type breakdown
// ---------------------------------------------------------------------------

/** Ordered primary card types, most specific first. */
const TYPE_ORDER = [
  "Creature",
  "Planeswalker",
  "Battle",
  "Instant",
  "Sorcery",
  "Artifact",
  "Enchantment",
  "Land",
] as const;

function primaryType(typeLine: string | undefined): string {
  if (!typeLine) return "Other";
  for (const t of TYPE_ORDER) {
    if (new RegExp(`\\b${t}\\b`, "i").test(typeLine)) return t;
  }
  return "Other";
}

/**
 * Categorize each card by its primary type. Counts weighted by copies.
 * Cards without metadata are skipped. Only types actually present are returned,
 * kept in a stable, meaningful order.
 */
export function typeBreakdown(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): { type: string; count: number }[] {
  const tally = new Map<string, number>();
  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    const type = primaryType(card.typeLine);
    tally.set(type, (tally.get(type) ?? 0) + copies(line));
  }
  const order = [...TYPE_ORDER, "Other"];
  const out: { type: string; count: number }[] = [];
  for (const type of order) {
    const count = tally.get(type);
    if (count) out.push({ type, count });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pip / source balance
// ---------------------------------------------------------------------------

export interface PipBalance {
  color: ColorLetter;
  /** Colored mana symbols demanded across nonland cards (weighted by copies). */
  pips: number;
  /** Cards that can PRODUCE this color (weighted by copies). */
  sources: number;
}

/**
 * Per-color demand (pips) vs supply (sources).
 * - pips: for each nonland card, count colored symbols in its manaCost, weighted
 *   by copies. Hybrid symbols like {W/U} count for BOTH colors (either can pay).
 *   Phyrexian ({W/P}) counts for its color. Generic/colorless ({2},{C},{X}) do
 *   not add to any color.
 * - sources: cards (lands, rocks, dorks — anything) whose producedMana includes
 *   the color, weighted by copies.
 */
export function pipBalance(deck: Deck, meta: Map<string, ScryfallCard>): PipBalance[] {
  const pips: Record<ColorLetter, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const sources: Record<ColorLetter, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };

  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    const n = copies(line);

    // Sources: any card that produces the color (lands included).
    if (card.producedMana) {
      for (const c of WUBRG) {
        if (card.producedMana.includes(c)) sources[c] += n;
      }
    }

    // Pips: only from nonland cards' mana cost.
    if (isLand(card) || !card.manaCost) continue;
    // Each {...} symbol; a symbol may name several colors (hybrid).
    const symbols = card.manaCost.match(/\{[^}]+\}/g) ?? [];
    for (const sym of symbols) {
      for (const c of WUBRG) {
        if (sym.includes(c)) pips[c] += n;
      }
    }
  }

  return WUBRG.map((color) => ({ color, pips: pips[color], sources: sources[color] }));
}

// ---------------------------------------------------------------------------
// Deck stats
// ---------------------------------------------------------------------------

/**
 * Aggregate deck stats. avgCmc is computed over NONLAND cards only (weighted by
 * copies); cards without metadata are excluded from the average. lands/nonlands
 * count only cards whose metadata is known; totalCards is the full mainboard
 * size (weighted). priceUsd sums priceUsd * copies over cards with a price.
 */
export function stats(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): { avgCmc: number; lands: number; nonlands: number; totalCards: number; priceUsd: number } {
  let lands = 0;
  let nonlands = 0;
  let totalCards = 0;
  let cmcSum = 0;
  let priceUsd = 0;

  for (const line of deck.cards) {
    const n = copies(line);
    totalCards += n;
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    if (typeof card.priceUsd === "number" && Number.isFinite(card.priceUsd)) {
      priceUsd += card.priceUsd * n;
    }
    if (isLand(card)) {
      lands += n;
    } else {
      nonlands += n;
      const cmc = Number.isFinite(card.cmc) ? (card.cmc as number) : 0;
      cmcSum += cmc * n;
    }
  }

  const avgCmc = nonlands > 0 ? cmcSum / nonlands : 0;
  return { avgCmc, lands, nonlands, totalCards, priceUsd };
}

// ---------------------------------------------------------------------------
// Commander (EDH) legality
// ---------------------------------------------------------------------------

/**
 * Names of mainboard cards whose colorIdentity is NOT a subset of the combined
 * commander color identity. Only meaningful when commanders are present and
 * their metadata is known; returns [] otherwise. Cards with unknown metadata
 * are skipped (cannot be judged). Returns unique display names.
 */
export function colorIdentityViolations(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): string[] {
  const commanders = deck.commanders ?? [];
  if (commanders.length === 0) return [];

  const allowed = new Set<string>();
  let knownCommander = false;
  for (const cmd of commanders) {
    const card = cardMeta(cmd.name, meta);
    if (!card) continue;
    knownCommander = true;
    for (const c of card.colorIdentity ?? []) allowed.add(c);
  }
  if (!knownCommander) return [];

  const seen = new Set<string>();
  const violations: string[] = [];
  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card || !card.colorIdentity) continue;
    const outside = card.colorIdentity.some((c) => !allowed.has(c));
    if (outside) {
      const key = normalizeName(line.name);
      if (!seen.has(key)) {
        seen.add(key);
        violations.push(line.name);
      }
    }
  }
  return violations;
}

/**
 * Mainboard cards with count > 1 that are not basic lands — EDH singleton
 * breaks. Does not require metadata (name-based). Non-basic lands with count > 1
 * still count as violations.
 */
export function singletonViolations(deck: Deck): DeckCard[] {
  const out: DeckCard[] = [];
  for (const line of deck.cards) {
    if (copies(line) <= 1) continue;
    if (BASIC_LANDS.has(normalizeName(line.name))) continue;
    out.push(line);
  }
  return out;
}
