// Commander (EDH command-zone) modeling for the analysis app.
// Given a deck's `commanders`, produce a CommanderProfile per commander:
//   - its mana value + colored pip breakdown (for color-source planning),
//   - whether it is a "mana doubler" (Kinnan / Mana Reflection style) and by how
//     much, and
//   - its first paid activated ability (cost + short effect), if any.
// Pure module: no React, no I/O. Heuristics run over Scryfall oracleText.

import type { Deck, ScryfallCard } from "../types";
import type { Color } from "./mana";
import { COLORS } from "./mana";
import { cardMeta } from "./deck";

export interface CommanderProfile {
  name: string;
  cmc: number; // mana value of the commander
  pips: Partial<Record<Color, number>>; // colored pips in its mana cost, e.g. {U:1,G:1}
  isManaDoubler: boolean; // Kinnan-style: extra mana when your nonland permanents tap for mana
  doublerBonus: number; // extra mana added per triggering tap (usually 1; 0 if not a doubler)
  activated?: { costText: string; manaCost: number; effect: string }; // a paid activated ability, if any
}

/**
 * Count colored pips in a mana cost string.
 * - {W}/{U}/{B}/{R}/{G} count 1 for their color.
 * - Hybrid like {W/U} counts 1 for BOTH W and U.
 * - Phyrexian {U/P} counts for U (the /P part is ignored).
 * - Generic {2}, {X}, {C}, {S} contribute no colored pips.
 * We tokenize on `{...}` groups and, within each group, add 1 to every WUBRG
 * letter present (a group like {W/U} touches two colors; {2/W} touches only W).
 */
export function parsePips(
  manaCost: string | undefined,
): Partial<Record<Color, number>> {
  const pips: Partial<Record<Color, number>> = {};
  if (!manaCost) return pips;
  const symbols = manaCost.match(/\{[^}]+\}/g) ?? [];
  for (const sym of symbols) {
    const inner = sym.slice(1, -1).toUpperCase(); // strip braces, e.g. "W/U", "U/P", "2"
    // Each WUBRG letter present in the symbol counts once for that color.
    // This correctly handles hybrid ({W/U} -> W and U) and phyrexian
    // ({U/P} -> U, since P is not a WUBRG color).
    for (const color of COLORS) {
      if (inner.includes(color)) {
        pips[color] = (pips[color] ?? 0) + 1;
      }
    }
  }
  return pips;
}

/**
 * Mana value (numeric) of a raw cost string such as a cost that appears before
 * the colon of an activated ability, e.g. "{3}{U}{U}" -> 5, "{T}" -> 0,
 * "{2}{W/U}" -> 3. Generic numeric symbols add their value; each colored/hybrid/
 * phyrexian pip adds 1; {X}, {T}, {Q}, {C}, {S} and the like add 0 for the
 * purposes of a static mana value.
 */
function manaValueOfCost(costText: string): number {
  const symbols = costText.match(/\{[^}]+\}/g) ?? [];
  let total = 0;
  for (const sym of symbols) {
    const inner = sym.slice(1, -1).toUpperCase();
    const asNum = Number(inner);
    if (Number.isFinite(asNum) && inner !== "" && /^\d+$/.test(inner)) {
      total += asNum; // generic like {2}
      continue;
    }
    // Any symbol containing a WUBRG or C mana letter counts as 1 pip of mana.
    // {X}, {T}, {Q}, {E}, {P}-only symbols contribute 0.
    if (/[WUBRGC]/.test(inner)) total += 1;
  }
  return total;
}

// Mana-doubler heuristic.
//
// We flag Kinnan / Mana Reflection style effects: those that ADD extra mana
// whenever one of YOUR nonland permanents (creature / artifact / permanent,
// but NOT plain lands) is tapped for mana.
//
// Positive signal: a "tap ... for mana" clause paired with an "add" clause and
// an additive qualifier (additional / one more / twice / double), AND a
// nonland-ish subject word (nonland / creature / artifact / permanent).
//
// We deliberately do NOT flag pure LAND doublers (e.g. "whenever a land is
// tapped for mana, add one mana of any type that land produced") — those are a
// different card class. If the text explicitly says "nonland", we always flag.
//
// Bonus interpretation: the model adds `doublerBonus` mana per triggering tap.
// Kinnan ("add one mana") and "one more"/"additional" => +1. "Twice that much"/
// "double" theoretically doubles the source's output, but since we model one
// extra unit per source we SIMPLIFY that to +1 as well (documented here).
function detectManaDoubler(oracle: string): {
  isManaDoubler: boolean;
  doublerBonus: number;
} {
  const text = oracle.toLowerCase();

  // Must talk about tapping something for mana. Both "tap X for mana" and
  // "X is tapped for mana" phrasings are covered by the [a-z ]* gap.
  const tapsForMana = /tap[a-z ]*\bfor mana\b/.test(text);
  if (!tapsForMana) return { isManaDoubler: false, doublerBonus: 0 };

  // Additive qualifier: the effect grants MORE mana. Covers Kinnan ("add one
  // mana of any type ... produced"), "one more"/"additional", and the
  // Reflection/Nyxbloom family ("twice"/"double"/"three times as much").
  const hasAdditive =
    /\badditional\b/.test(text) ||
    /\bone more\b/.test(text) ||
    /\btwice\b/.test(text) ||
    /\bdouble\b/.test(text) ||
    /\b(?:three|four) times as much\b/.test(text) ||
    /add one mana of any type/.test(text);

  // Subject must be nonland-ish (not a plain land-only doubler). If the text
  // says "nonland" we always flag; otherwise creature/artifact/permanent count.
  const explicitNonland = /\bnonland\b/.test(text);
  const nonlandSubject =
    explicitNonland ||
    /\bcreature\b/.test(text) ||
    /\bartifact\b/.test(text) ||
    /\bpermanent\b/.test(text);

  // Explicit "nonland" + "tap for mana" is a hard yes (Kinnan's real text).
  if (explicitNonland) {
    return { isManaDoubler: true, doublerBonus: 1 };
  }

  if (hasAdditive && nonlandSubject) {
    return { isManaDoubler: true, doublerBonus: 1 };
  }

  return { isManaDoubler: false, doublerBonus: 0 };
}

// Paid-activated-ability heuristic.
//
// Look for a `cost: effect` clause where the cost portion contains at least one
// mana symbol (any {..} that has a WUBRG/C letter or a generic number). We scan
// the oracle text line by line and, within each line, take the substring before
// the FIRST colon as the candidate cost. To avoid matching reminder text or
// "choose one" style colons, we require the candidate cost to be composed only
// of mana/tap symbols and separators (commas, spaces) — i.e. it looks like a
// real activation cost.
//
// manaCost = mana value of the cost (generic + colored pips); a tap-only cost
// like "{T}" yields manaCost 0. effect = the first sentence after the colon,
// trimmed. We return the FIRST clause that has a mana cost (>= 0 mana value but
// containing mana symbols); if none qualifies, activated is left undefined.
function detectActivated(
  oracle: string,
): { costText: string; manaCost: number; effect: string } | undefined {
  // Split on newlines (Scryfall joins abilities with \n) but also consider the
  // whole text as one line as a fallback.
  const lines = oracle.split(/\n/).flatMap((l) => l.split(/(?<=\.)\s+(?=[^a-z])/));

  // A cost token is a run of mana/tap-style symbols possibly separated by
  // ", " — e.g. "{3}{U}{U}", "{2}{G}, {T}", "{T}".
  const costTokenRe = /^((?:\{[^}]+\}|,\s*|\s+)+):\s*(.+)$/;

  for (const line of lines) {
    const trimmed = line.trim();
    const m = trimmed.match(costTokenRe);
    if (!m) continue;
    const costText = m[1].trim();
    const rest = m[2].trim();

    // The cost must be built from real activation symbols: mana ({2},{U},{W/U},
    // {U/P},{C},{X},{S}) or tap/untap ({T},{Q}). Tap-only ({T}) is allowed and
    // contributes manaCost 0, but still counts as an activated ability per the
    // spec. This also rules out loyalty ("−3:") and prose colons, since those
    // never match the all-symbol costTokenRe above anyway.
    const hasCostSymbol = /\{(?:\d+|[wubrgcxsp/]+|t|q)\}/i.test(costText);
    if (!hasCostSymbol) continue;

    // effect = first sentence of the remainder.
    const firstSentence = rest.split(/(?<=\.)\s/)[0].trim();

    return {
      costText,
      manaCost: manaValueOfCost(costText),
      effect: firstSentence,
    };
  }
  return undefined;
}

/**
 * Build a CommanderProfile for each card in `deck.commanders`. Cards without
 * metadata still yield a profile (with zeros/empties) so the array length
 * matches the number of commanders.
 */
export function analyzeCommander(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): CommanderProfile[] {
  const out: CommanderProfile[] = [];
  for (const c of deck.commanders ?? []) {
    const card = cardMeta(c.name, meta);
    const oracle = card?.oracleText ?? "";
    const { isManaDoubler, doublerBonus } = detectManaDoubler(oracle);
    const activated = detectActivated(oracle);
    out.push({
      name: card?.name ?? c.name,
      cmc: card?.cmc ?? 0,
      pips: parsePips(card?.manaCost),
      isManaDoubler,
      doublerBonus,
      ...(activated ? { activated } : {}),
    });
  }
  return out;
}
