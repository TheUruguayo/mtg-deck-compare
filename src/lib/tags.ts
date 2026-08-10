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

/**
 * Ramp subcategory (only set when the card is tagged `ramp`).
 * - dork: a creature that produces mana (Llanowar Elves, Birds of Paradise).
 * - rock: an artifact that produces mana (Sol Ring, Signets).
 * - land: an instant/sorcery that searches for / puts a land onto the battlefield
 *   (Rampant Growth, Cultivate).
 * - ritual: a one-shot instant/sorcery that adds mana (Dark Ritual) — NOT a
 *   permanent, so the mana is transient.
 * - reducer: a cost reducer ("spells you cast cost {N} less").
 */
export type RampKind = "dork" | "rock" | "land" | "ritual" | "reducer";

export const ALL_RAMP_KINDS: RampKind[] = ["dork", "rock", "land", "ritual", "reducer"];

export interface CardTags {
  tags: Tag[];
  /** Estimated cards drawn by this single card, 0 if it is not a draw card. */
  drawCount: number;
  /** Ramp subcategory, present only when `tags` includes "ramp". */
  rampKind?: RampKind;
  /** True when this is a tutor that specifically fetches a land (land ramp). */
  isLandTutor?: boolean;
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
 *   / puts a land onto the battlefield, OR it is a cost reducer ("spells you cast
 *   cost {N} less"). When tagged ramp, `rampKind` classifies it (see RampKind).
 * - draw: oracle matches /draw N cards?/ but NOT "opponent draws" / "each player
 *   draws" / "target opponent" (symmetric/opponent draw is not card advantage).
 *   drawCount estimated via estimateDraw.
 * - tutor: "search your library for" (also tagged ramp when it fetches a land;
 *   `isLandTutor` marks that split).
 * - removal: interaction that answers a permanent/creature: destroy/exile a
 *   specific permanent type, -X/-X, fight, edict ("target player sacrifices"),
 *   or damage that can hit a creature / "any target". Burn that can ONLY hit
 *   players/opponents/face ("deals N damage to target player/each opponent") is
 *   NOT removal.
 * - boardwipe: "destroy all" / "exile all" / mass sacrifice / "damage to each".
 * - counter: "counter target spell/ability".
 * - recursion: return/put something "from your graveyard".
 * - protection: only when the card GRANTS a save/protection to your side or
 *   protects broadly. A vanilla card that merely HAS hexproof/ward/indestructible
 *   as its OWN keyword (self-protection) is NOT tagged — self-protection is not a
 *   deck-wide protection tool. See the protection block below.
 */
export function classifyCard(card: ScryfallCard): CardTags {
  const tags: Tag[] = [];
  const type = card.typeLine ?? "";
  const text = card.oracleText ?? "";
  const produces = card.producedMana ?? [];

  const isLandCard = /\bland\b/i.test(type);
  if (isLandCard) tags.push("land");

  const isCreature = /\bcreature\b/i.test(type);
  const isArtifact = /\bartifact\b/i.test(type);
  const isSpell = /\b(instant|sorcery)\b/i.test(type);

  const isPermanentRamp = (isArtifact || isCreature) && produces.length > 0;
  const addsMana = /add \{/i.test(text);
  const fetchesLand = /search your library for (?:[^.]*?)\bland/i.test(text);
  const putsLandOnBattlefield =
    fetchesLand || /put[^.]*\bland[^.]*onto the battlefield/i.test(text);
  // Cost reducer: "spells you cast cost {1} less", "costs 2 less to cast", etc.
  const isReducer = /costs?\s+(?:\{[^}]+\}|\d+)\s+less/i.test(text);

  let rampKind: RampKind | undefined;
  if (
    !isLandCard &&
    (isPermanentRamp || addsMana || putsLandOnBattlefield || isReducer)
  ) {
    tags.push("ramp");
    // Subcategory precedence: a cost reducer is a reducer regardless of type;
    // otherwise classify by permanent type, then land ramp, then ritual.
    if (isReducer) rampKind = "reducer";
    else if (isCreature) rampKind = "dork";
    else if (isArtifact) rampKind = "rock";
    else if (putsLandOnBattlefield) rampKind = "land";
    else if (isSpell && addsMana) rampKind = "ritual";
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
  let isLandTutor: boolean | undefined;
  if (/search your library for/i.test(text)) {
    tags.push("tutor");
    isLandTutor = fetchesLand;
  }

  // Removal — interaction that actually answers a permanent/creature.
  //  - destroy/exile a SPECIFIC permanent type (not "target player").
  //  - -X/-X (shrink to death), fight, edict ("target player sacrifices ...").
  //  - damage that can hit a creature/permanent or "any target".
  // Burn that can ONLY hit players/opponents/face is intentionally EXCLUDED.
  const destroyExileTarget =
    /(destroy|exile) target[^.]*\b(creature|permanent|artifact|enchantment|planeswalker|nonland|land|token)\b/i.test(
      text,
    );
  const damageAnyTarget = /deals?\s+(?:\d+|x)\s+damage to any target/i.test(text);
  const damageToCreature =
    /deals?\s+(?:\d+|x)\s+damage to target[^.]*\b(creature|planeswalker|permanent)\b/i.test(
      text,
    );
  const minusCounters = /-(?:\d+|x)\/-(?:\d+|x)/i.test(text);
  const fights = /\bfights?\b/i.test(text);
  const edict =
    /target player sacrifices a? ?(?:creature|permanent)/i.test(text) ||
    /each (?:player|opponent) sacrifices a? ?(?:creature|permanent)/i.test(text);
  if (
    destroyExileTarget ||
    damageAnyTarget ||
    damageToCreature ||
    minusCounters ||
    fights ||
    edict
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

  // Protection — only when the card GRANTS a save to YOUR side, or protects
  // broadly. Key distinction from the previous heuristic:
  //   Self-protection (a creature that merely HAS hexproof/ward/indestructible as
  //   its own printed keyword) is NOT protection — it defends only itself and is
  //   not a deck-building "protection" tool. So we do NOT look at `keywords` nor
  //   at bare keyword mentions in the text.
  // What DOES count:
  //   1. Grant phrasing: "... gain(s) hexproof/shroud/indestructible/protection/
  //      ward ..." (targeted or board-wide "creatures you control gain ...").
  //   2. Broad saves: "prevent all (combat) damage", "phase out",
  //      "can't be countered".
  const grantsKeyword =
    /gains?\s+[^.]*\b(hexproof|shroud|indestructible|protection|ward)\b/i.test(text);
  const isProtection =
    grantsKeyword ||
    /can't be countered/i.test(text) ||
    /\bphase(?:s)? out\b/i.test(text) ||
    /prevent all (?:combat )?damage/i.test(text);
  if (isProtection) tags.push("protection");

  // De-dup while preserving order.
  const seen = new Set<Tag>();
  const uniqueTags = tags.filter((t) => (seen.has(t) ? false : (seen.add(t), true)));
  return { tags: uniqueTags, drawCount, rampKind, isLandTutor };
}

export interface DeckTagSummary {
  byTag: Record<Tag, { count: number; names: string[] }>;
  /** Estimated total cards the deck can draw (drawCount * copies, summed). */
  totalDraw: number;
  /** Ramp cards split by subcategory (copies-weighted). Sums to byTag.ramp.count. */
  rampByKind: Record<RampKind, number>;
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
  const rampByKind = {} as Record<RampKind, number>;
  for (const k of ALL_RAMP_KINDS) rampByKind[k] = 0;
  let totalDraw = 0;

  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    const n = Number.isFinite(line.count) && line.count > 0 ? line.count : 1;
    const { tags, drawCount, rampKind } = classifyCard(card);
    totalDraw += drawCount * n;
    if (rampKind) rampByKind[rampKind] += n;
    const key = normalizeName(line.name);
    for (const tag of tags) {
      byTag[tag].count += n;
      if (!nameSeen[tag].has(key)) {
        nameSeen[tag].add(key);
        byTag[tag].names.push(line.name);
      }
    }
  }

  return { byTag, totalDraw, rampByKind };
}
