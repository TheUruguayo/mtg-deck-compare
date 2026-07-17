// Heuristic card categorization from Scryfall fields (fully client-side, no
// external API). These are best-effort tags for deck composition insight, not a
// rules engine — false positives/negatives are acceptable and documented.

import type { Deck, ScryfallCard } from "../types";
import { cardMeta } from "./deck";
import { normalizeName } from "./normalize";

export type Tag =
  | "ramp"
  | "draw"
  | "tutor"
  | "removal"
  | "boardwipe"
  | "counter"
  | "recursion"
  | "protection"
  | "land";

export const ALL_TAGS: Tag[] = [
  "ramp",
  "draw",
  "tutor",
  "removal",
  "boardwipe",
  "counter",
  "recursion",
  "protection",
  "land",
];

export interface CardTags {
  tags: Tag[];
  /** Estimated cards drawn by this single card, 0 if it is not a draw card. */
  drawCount: number;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
};

/**
 * Estimate how many cards a "draw ... cards" clause pulls.
 * Heuristic: parse the word/number before "card(s)". Digits are used directly;
 * number-words map via NUMBER_WORDS; "X" (and anything unknown) floors to 1.
 * Only the first matching clause is measured.
 */
function estimateDraw(text: string): number {
  const m = text.match(/draw ([\w-]+) cards?/i);
  if (!m) return 0;
  const token = m[1].toLowerCase();
  if (/^\d+$/.test(token)) return parseInt(token, 10);
  if (token in NUMBER_WORDS) return NUMBER_WORDS[token];
  return 1; // "X", "that many", etc. → floor of 1
}

/**
 * Classify a single card into zero or more tags.
 *
 * - land: type line contains "Land".
 * - ramp: produces mana AND is a nonland permanent (Artifact/Creature), OR the
 *   oracle text literally adds mana ("add {..."), OR it searches the library for
 *   a land ("search your library for a ... land").
 * - draw: oracle matches /draw N cards?/ but NOT "opponent draws" / "each player
 *   draws" / "target opponent" (symmetric/opponent draw is not card advantage).
 *   drawCount estimated via estimateDraw.
 * - tutor: "search your library for" (also tagged ramp when it fetches a land).
 * - removal: single-target destroy/exile, or "deals N damage to target/any".
 * - boardwipe: "destroy all" / "exile all" / mass sacrifice / "damage to each".
 * - counter: "counter target spell/ability".
 * - recursion: return/put something "from your graveyard".
 * - protection: defensive keywords/effects that protect your side (hexproof,
 *   ward, shroud, indestructible, protection from, can't be countered,
 *   regenerate, phase out, prevent all damage). See PROTECTION_* below.
 */
export function classifyCard(card: ScryfallCard): CardTags {
  const tags: Tag[] = [];
  const type = card.typeLine ?? "";
  const text = card.oracleText ?? "";
  const produces = card.producedMana ?? [];
  const keywords = card.keywords ?? [];

  const isLandCard = /\bland\b/i.test(type);
  if (isLandCard) tags.push("land");

  const isPermanentRamp =
    (/\bartifact\b/i.test(type) || /\bcreature\b/i.test(type)) && produces.length > 0;
  const addsMana = /add \{/i.test(text);
  const fetchesLand = /search your library for (?:[^.]*?)\bland/i.test(text);
  if (!isLandCard && (isPermanentRamp || addsMana || fetchesLand)) {
    tags.push("ramp");
  }

  // Draw — exclude opponent / symmetric draw.
  const opponentDraw =
    /(opponent|each player|target opponent|that player)[^.]*draws?/i.test(text);
  let drawCount = 0;
  if (!opponentDraw && /draw [\w-]+ cards?/i.test(text)) {
    tags.push("draw");
    drawCount = estimateDraw(text);
  }

  // Tutor — any library search (land ramp already covered above but harmless).
  if (/search your library for/i.test(text)) tags.push("tutor");

  // Removal — single target.
  if (
    /(destroy|exile) target/i.test(text) ||
    /deals? \d+ damage to (target|any)/i.test(text)
  ) {
    tags.push("removal");
  }

  // Board wipe — mass effects.
  if (
    /destroy all/i.test(text) ||
    /exile all/i.test(text) ||
    /each (creature|player|opponent)[^.]*(sacrific|destroy)/i.test(text) ||
    /damage to each/i.test(text)
  ) {
    tags.push("boardwipe");
  }

  // Counter.
  if (/counter target (spell|ability)/i.test(text)) tags.push("counter");

  // Recursion — from your graveyard.
  if (/(return|put)[^.]*from your graveyard/i.test(text)) tags.push("recursion");

  // Protection — cards that keep your permanents/you alive or untargetable.
  // Heuristic (best-effort, false positives acceptable):
  //   1. Evergreen defensive keywords, matched via the `keywords` array OR the
  //      oracle text. These are self-referential on this card ~always (a vanilla
  //      creature "has hexproof"), or granted to your side by a spell/ability.
  //      Opponent-facing grants ("your opponents' creatures gain ...") are rare
  //      enough that we don't special-case them — accepted per spec.
  //   2. Explicit "gains?/gain(s)? <keyword>" grant phrasing (e.g. "gains
  //      indestructible", "gains hexproof", "gains protection", "hexproof from").
  //   3. Save/shield effects: "can't be countered", "regenerate", "phase out",
  //      "prevent all damage".
  const keywordText = keywords.join(" ");
  const isProtection =
    /\b(hexproof|shroud|indestructible|ward)\b/i.test(keywordText) ||
    /\bprotection from\b/i.test(keywordText) ||
    /\b(hexproof|shroud|indestructible|ward)\b/i.test(text) ||
    /\bprotection from\b/i.test(text) ||
    /\bhexproof from\b/i.test(text) ||
    /gains?\s+(?:[\w\s,]*?)?(?:hexproof|shroud|indestructible|protection)\b/i.test(text) ||
    /gain(?:s)?\s+.*\bindestructible\b/i.test(text) ||
    /can't be countered/i.test(text) ||
    /\bregenerate\b/i.test(text) ||
    /\bphase(?:s)? out\b/i.test(text) ||
    /prevent all (?:combat )?damage/i.test(text);
  if (isProtection) tags.push("protection");

  // De-dup while preserving order.
  const seen = new Set<Tag>();
  const uniqueTags = tags.filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
  return { tags: uniqueTags, drawCount };
}

export interface DeckTagSummary {
  byTag: Record<Tag, { count: number; names: string[] }>;
  /** Estimated total cards the deck can draw (drawCount * copies, summed). */
  totalDraw: number;
}

/**
 * Aggregate tags across the mainboard. Counts are weighted by copies; names are
 * a unique list of display names per tag (in deck order). totalDraw sums each
 * card's estimated drawCount times its copies. Cards without metadata are
 * skipped.
 */
export function summarizeTags(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): DeckTagSummary {
  const byTag = {} as Record<Tag, { count: number; names: string[] }>;
  const nameSeen = {} as Record<Tag, Set<string>>;
  for (const t of ALL_TAGS) {
    byTag[t] = { count: 0, names: [] };
    nameSeen[t] = new Set<string>();
  }
  let totalDraw = 0;

  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    const n = Number.isFinite(line.count) && line.count > 0 ? line.count : 1;
    const { tags, drawCount } = classifyCard(card);
    totalDraw += drawCount * n;
    const key = normalizeName(line.name);
    for (const tag of tags) {
      byTag[tag].count += n;
      if (!nameSeen[tag].has(key)) {
        nameSeen[tag].add(key);
        byTag[tag].names.push(line.name);
      }
    }
  }

  return { byTag, totalDraw };
}
