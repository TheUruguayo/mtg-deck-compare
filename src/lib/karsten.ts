// Frank Karsten style "how many colored sources do I need?" mana-base health.
//
// Frank Karsten's articles (ChannelFireball, "How Many Colored Mana Sources Do
// You Need to Consistently Cast Your Spells?" and its Commander follow-ups)
// publish tables of the number of sources of a color you need to RELIABLY (~90%)
// have that color available by the turn you want to cast a spell that demands a
// given number of colored pips. This module adapts that guidance to a ~99-card
// singleton (Commander) library.
//
// This is documented GUIDANCE, not gospel: the table below is a compact,
// hand-tuned approximation of Karsten's Commander numbers, not an exact copy.
//
// Pure module: no React, no I/O.

import type { Deck, ScryfallCard } from "../types";
import { cardMeta, isLand, librarySize } from "./deck";
import { type Color, COLORS, colorSources, commanderColors } from "./mana";

/**
 * Base sources needed in a 99-card deck to reliably have `pips` colored sources
 * available ON CURVE (i.e. by the earliest turn you could cast the spell, which
 * for an N-pip single-color cost is turn N). Values follow Karsten's Commander
 * guidance rounded to compact anchors:
 *   1 pip  ≈ 19 sources   (Karsten: ~18-20)
 *   2 pips ≈ 27 sources   (Karsten: ~26-28)
 *   3 pips ≈ 33 sources   (Karsten: ~32+)
 * Deeper pip counts extrapolate linearly (~+5 per extra pip).
 */
const BASE_SOURCES_99: Record<number, number> = {
  1: 19,
  2: 27,
  3: 33,
  4: 38,
  5: 43,
};

/**
 * Extra/fewer sources per turn away from the "on curve" turn. Casting a spell a
 * turn EARLIER than its natural curve turn needs a few more sources; a turn later
 * needs a few fewer. ~1.5 sources/turn is a reasonable slope from Karsten's
 * tables.
 */
const SOURCES_PER_TURN = 1.5;

/**
 * Approximate Karsten "sources needed" for a `pipsOfColor`-pip requirement you
 * want castable by `turnWanted`, in a `deckSize`-card deck (default 99).
 *
 * - 0 (or fewer) pips → 0 sources.
 * - The base comes from `BASE_SOURCES_99` (or a linear extrapolation).
 * - We shift by (turnWanted - naturalTurn) * SOURCES_PER_TURN, where the natural
 *   turn for an N-pip single-color cost is turn N (earliest it can be cast).
 * - Scaled linearly by deckSize/99 and clamped to [pips, deckSize].
 */
export function sourcesNeeded(
  pipsOfColor: number,
  turnWanted: number,
  deckSize = 99,
): number {
  const pips = Math.floor(pipsOfColor);
  if (pips <= 0) return 0;

  const base =
    BASE_SOURCES_99[pips] ?? BASE_SOURCES_99[5] + (pips - 5) * 5;

  const naturalTurn = pips; // earliest turn an N-pip single-color cost is payable
  const turnAdj = (turnWanted - naturalTurn) * SOURCES_PER_TURN;

  const scale = deckSize / 99;
  const raw = (base - turnAdj) * scale;

  const lo = pips; // you always need at least `pips` sources to make the pips
  const hi = deckSize;
  return Math.max(lo, Math.min(hi, Math.round(raw)));
}

export interface ColorHealth {
  color: Color;
  /** Total colored pips of this color demanded across the deck (copies-weighted). */
  pips: number;
  /** Sources of this color you actually have (corrected colorSources). */
  have: number;
  /** Karsten-style sources you should want. */
  need: number;
  /** have - need. Negative means under-supplied. */
  delta: number;
  status: "ok" | "low" | "veryLow";
}

/** Effective copy count for a deck line (>=1). */
function copies(count: number): number {
  return Number.isFinite(count) && count > 0 ? count : 1;
}

/**
 * Per-color mana-base health. Colors considered are the commander color identity
 * when present, otherwise every color that has at least one pip in the deck.
 *
 * For each color:
 *  - `pips`     = total colored pips demanded across nonland cards (hybrid
 *                 symbols count for each color they can pay).
 *  - intensity  = the MOST demanding single card of that color (max pips on one
 *                 card, capped at 3), which is what sizes your requirement; we
 *                 want its pips castable on curve (turnWanted = intensity).
 *  - `have`     = corrected `colorSources` for the color (lands + rocks/dorks).
 *  - `need`     = sourcesNeeded(intensity, intensity, librarySize).
 *  - `status`   = "ok" if delta >= 0, "veryLow" if delta <= -5, else "low".
 */
export function manaBaseHealth(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): ColorHealth[] {
  const totalPips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const maxPips: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };

  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card || isLand(card) || !card.manaCost) continue;
    const n = copies(line.count);
    const symbols = card.manaCost.match(/\{[^}]+\}/g) ?? [];
    const perCard: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const sym of symbols) {
      for (const c of COLORS) {
        if (sym.includes(c)) perCard[c]++;
      }
    }
    for (const c of COLORS) {
      totalPips[c] += perCard[c] * n;
      if (perCard[c] > maxPips[c]) maxPips[c] = perCard[c];
    }
  }

  const have = new Map<Color, number>(
    colorSources(deck, meta).map((s) => [s.color, s.sources]),
  );
  const N = librarySize(deck);

  // Which colors to report: commander identity, else any color with demand.
  const cmd = commanderColors(deck, meta);
  const colors = cmd.length > 0 ? cmd : COLORS.filter((c) => totalPips[c] > 0);

  return colors.map((color) => {
    const pips = totalPips[color];
    // Intensity: heaviest single-card demand (capped at 3). If the color appears
    // via the commander but has no spell demand yet, treat it as a 1-pip need so
    // we still recommend a baseline number of sources.
    const heaviest = maxPips[color] > 0 ? maxPips[color] : cmd.includes(color) ? 1 : 0;
    const intensity = Math.min(3, heaviest);
    const h = have.get(color) ?? 0;
    const need = intensity > 0 ? sourcesNeeded(intensity, intensity, N) : 0;
    const delta = h - need;
    const status: ColorHealth["status"] =
      delta >= 0 ? "ok" : delta <= -5 ? "veryLow" : "low";
    return { color, pips, have: h, need, delta, status };
  });
}
