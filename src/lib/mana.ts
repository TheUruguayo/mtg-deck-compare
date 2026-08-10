// Color / mana-source model for Commander decks:
//  - which colors your lands can produce (fetch/tutor lands counted flexibly),
//  - the probability of having a source of each commander color by each turn,
//  - a "what-if" transform that swaps N nonlands for N basics of a color.
// Pure module: no React, no I/O.

import type { Deck, DeckCard, ScryfallCard } from "../types";
import { normalizeName } from "./normalize";
import { librarySize, cardMeta, isLand } from "./deck";
import { hypergeometricAtLeast } from "./probability";

export type Color = "W" | "U" | "B" | "R" | "G";
export const COLORS: Color[] = ["W", "U", "B", "R", "G"];

export const BASIC_FOR_COLOR: Record<Color, string> = {
  W: "Plains",
  U: "Island",
  B: "Swamp",
  R: "Mountain",
  G: "Forest",
};

// Basic land type name → color, used to read what a fetch land can get.
const TYPE_TO_COLOR: Record<string, Color> = {
  plains: "W",
  island: "U",
  swamp: "B",
  mountain: "R",
  forest: "G",
};

/** Union of the commander(s) color identity. Falls back to [] if unknown. */
export function commanderColors(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): Color[] {
  const set = new Set<Color>();
  for (const c of deck.commanders ?? []) {
    const ci = cardMeta(c.name, meta)?.colorIdentity ?? [];
    for (const letter of ci) {
      if ((COLORS as string[]).includes(letter)) set.add(letter as Color);
    }
  }
  return COLORS.filter((c) => set.has(c));
}

/** True if the card is a LAND that searches your library for land(s). */
export function isLandTutor(card: ScryfallCard | undefined): boolean {
  if (!isLand(card)) return false;
  const text = card?.oracleText?.toLowerCase() ?? "";
  // Matches "…for a basic land card" (Evolving Wilds) AND real fetchlands that
  // name basic land TYPES without the word "land" ("a Plains or Island card").
  return /search your library for .*(land|plains|island|swamp|mountain|forest)/.test(
    text,
  );
}

/**
 * Colors a single land can provide.
 * - Normal land: its `producedMana` ∩ WUBRG.
 * - Land-tutor/fetch: the basic-land-type colors named in its text; if it only
 *   says "a land"/"a basic land" generically, treat it as flexible for all
 *   `fallback` colors (typically the commander's colors).
 */
export function landColorsProvided(
  card: ScryfallCard | undefined,
  fallback: Color[],
): Color[] {
  if (!isLand(card)) return [];
  if (isLandTutor(card)) {
    const text = card?.oracleText?.toLowerCase() ?? "";
    const named = new Set<Color>();
    for (const [type, color] of Object.entries(TYPE_TO_COLOR)) {
      if (text.includes(type)) named.add(color);
    }
    // Generic fetch ("a land", "a basic land") with no specific type → flexible.
    return named.size > 0 ? [...named] : [...fallback];
  }
  const produced = (card?.producedMana ?? []).filter((m) =>
    (COLORS as string[]).includes(m),
  ) as Color[];
  return produced;
}

export interface ColorSourceInfo {
  color: Color;
  /** Land cards (weighted by copies) that can produce/fetch this color. */
  sources: number;
}

/**
 * Count mana sources per color (copies-weighted). Counts BOTH lands and nonland
 * mana producers (rocks/dorks):
 *  - Lands: use the flexible land/tutor color logic (`landColorsProvided`), so a
 *    fetch/tutor land counts as a source for every color it can get (the standard
 *    deckbuilding approximation). `fallback` for generic fetches defaults to the
 *    commander colors (or all 5).
 *  - Nonland producers (mana rocks/dorks): any WUBRG color in `producedMana`
 *    counts as a source for that color. Colorless-only producers (e.g. Sol Ring,
 *    producedMana ["C"]) contribute to no color, as expected.
 *
 * Counting nonland producers aligns this with `pipBalance` (which already counts
 * every card's `producedMana`) and stops underestimating P(color) in decks that
 * lean on artifact ramp / mana dorks.
 */
export function colorSources(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): ColorSourceInfo[] {
  const cmdColors = commanderColors(deck, meta);
  const fallback = cmdColors.length > 0 ? cmdColors : COLORS;
  const counts: Record<Color, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  for (const c of deck.cards) {
    const card = cardMeta(c.name, meta);
    if (!card) continue;
    const n = c.count > 0 ? c.count : 1;
    if (isLand(card)) {
      // Lands (incl. fetches/tutors) via the flexible land-color logic.
      for (const color of landColorsProvided(card, fallback)) {
        counts[color] += n;
      }
    } else {
      // Nonland mana producers (rocks/dorks): each produced WUBRG color counts.
      for (const m of card.producedMana ?? []) {
        if ((COLORS as string[]).includes(m)) counts[m as Color] += n;
      }
    }
  }
  return COLORS.map((color) => ({ color, sources: counts[color] }));
}

/** Cards seen by end of `turn` (turn 0 = opening 7). */
export function cardsSeenByTurn(turn: number, onThePlay: boolean): number {
  if (turn <= 0) return 7;
  return 7 + (onThePlay ? turn - 1 : turn);
}

export interface ColorCurvePoint {
  turn: number;
  cardsSeen: number;
  /** P(≥1 land source of each color) among cardsSeen. */
  probByColor: Partial<Record<Color, number>>;
}

/**
 * Probability of having drawn at least one source of each color by each turn.
 * Only the requested colors (default: commander colors) are computed.
 */
export function colorAvailability(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  opts?: { maxTurn?: number; onThePlay?: boolean; colors?: Color[] },
): ColorCurvePoint[] {
  const maxTurn = opts?.maxTurn ?? 10;
  const onThePlay = opts?.onThePlay ?? true;
  const colors = opts?.colors ?? commanderColors(deck, meta);
  const N = librarySize(deck);
  const sources = colorSources(deck, meta);
  const kByColor = new Map<Color, number>(
    sources.map((s) => [s.color, s.sources]),
  );

  const points: ColorCurvePoint[] = [];
  for (let turn = 0; turn <= maxTurn; turn++) {
    const cardsSeen = Math.min(N, cardsSeenByTurn(turn, onThePlay));
    const probByColor: Partial<Record<Color, number>> = {};
    for (const color of colors) {
      const K = kByColor.get(color) ?? 0;
      probByColor[color] = hypergeometricAtLeast(N, K, cardsSeen, 1);
    }
    points.push({ turn, cardsSeen, probByColor });
  }
  return points;
}

/**
 * What-if: swap `count` nonland cards (highest mana value first) for `count`
 * basic lands of `color`. Keeps the library size constant. Returns a NEW deck
 * (commanders untouched). Used to preview curve/color/hand impact.
 */
export function applyLandWhatIf(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  color: Color,
  count: number,
): Deck {
  if (count <= 0) return deck;

  const cards: DeckCard[] = deck.cards.map((c) => ({ ...c }));

  // Remove `count` copies from nonlands, most expensive first.
  const nonlandIdx = cards
    .map((c, i) => ({ i, cmc: cardMeta(c.name, meta)?.cmc ?? 0, isL: isLand(cardMeta(c.name, meta)) }))
    .filter((x) => !x.isL)
    .sort((a, b) => b.cmc - a.cmc);

  let toRemove = count;
  for (const { i } of nonlandIdx) {
    if (toRemove <= 0) break;
    const take = Math.min(cards[i].count, toRemove);
    cards[i].count -= take;
    toRemove -= take;
  }
  const pruned = cards.filter((c) => c.count > 0);

  // Add `count` basics of the chosen color (merge if already present).
  const basic = BASIC_FOR_COLOR[color];
  const key = normalizeName(basic);
  const existing = pruned.find((c) => normalizeName(c.name) === key);
  if (existing) existing.count += count;
  else pruned.push({ name: basic, count });

  return { ...deck, cards: pruned };
}
