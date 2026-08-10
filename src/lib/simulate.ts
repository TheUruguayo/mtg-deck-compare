// Hand simulator engine (pure, no React).
//
// Commander/EDH context: the shuffled library is `expandLibrary(deck)` (99-ish
// cards); the commander(s) live in the command zone and are NEVER drawn. An
// opening hand is 7 cards. All randomness flows through an injectable `rng`
// (defaults to Math.random) so tests can seed it for determinism.

import type { Deck, ScryfallCard } from "../types";
import {
  expandLibrary,
  librarySize,
  copiesOf,
  cardMeta,
  isLand,
  type LibraryCard,
} from "./deck";
import { hypergeometricAtLeast } from "./probability";

/**
 * Fisher–Yates shuffle. Returns a NEW array; the input is left untouched.
 * `rng` must return a float in [0, 1); defaults to Math.random.
 */
export function shuffle<T>(arr: T[], rng: () => number = Math.random): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * Draw an opening hand: shuffle the library (command zone excluded) and take
 * the first `handSize` cards (default 7). If the library is smaller than
 * `handSize`, the whole library is returned.
 */
export function drawOpeningHand(
  deck: Deck,
  handSize = 7,
  rng: () => number = Math.random,
): LibraryCard[] {
  const shuffled = shuffle(expandLibrary(deck), rng);
  return shuffled.slice(0, handSize);
}

/** Summary stats for a single concrete hand. */
export interface HandStats {
  /** Number of lands in the hand. */
  lands: number;
  /** Average mana value across the hand (missing cmc counts as 0). */
  avgCmc: number;
}

/**
 * Count lands and average CMC of a concrete hand. Lands are detected via the
 * card's type line through `isLand(cardMeta(...))`; a missing `cmc` is 0.
 */
export function handStats(
  hand: LibraryCard[],
  meta: Map<string, ScryfallCard>,
): HandStats {
  if (hand.length === 0) return { lands: 0, avgCmc: 0 };
  let lands = 0;
  let cmcSum = 0;
  for (const card of hand) {
    const info = cardMeta(card.name, meta);
    if (isLand(info)) lands++;
    cmcSum += info?.cmc ?? 0;
  }
  return { lands, avgCmc: cmcSum / hand.length };
}

/**
 * London mulligan helper. Under the London rule the player always draws a full
 * 7 and, after mulliganing `mulligans` times, bottoms `mulligans` cards of
 * their choosing. Which cards to bottom is a UI/strategy decision, so for a
 * fresh redraw we simply return a new 7-card draw; the caller shows the
 * "bottom N cards" instruction. `handSize` defaults to 7.
 */
export function londonMulligan(
  deck: Deck,
  mulligans: number,
  handSize = 7,
  rng: () => number = Math.random,
): LibraryCard[] {
  // The number of cards to bottom equals `mulligans`; it is a display concern,
  // referenced here only to keep the parameter meaningful for callers.
  void mulligans;
  return drawOpeningHand(deck, handSize, rng);
}

/** Aggregate result of a Monte-Carlo run over many opening hands. */
export interface SimSummary {
  /** How many hands were simulated. */
  trials: number;
  /** index = #lands in the opening `handSize`; value = probability 0..1. */
  landDistribution: number[];
  /** Mean number of lands in the opening hand. */
  avgLands: number;
  /** % of hands with a keepable 2..5 lands (0..100). */
  keepablePct: number;
  /** index k = P(>= k lands in the opening hand), k = 0..handSize. */
  atLeastLands: number[];
  /**
   * index t = mean cumulative lands seen by the END of turn t across trials.
   * t = 0 is the opening hand; each later turn draws ~1 more card from the
   * shuffled library. On the play there is no draw on turn 1.
   */
  expectedLandsByTurn: number[];
}

export interface SimulateOpts {
  trials?: number;
  handSize?: number;
  maxTurn?: number;
  /** On the play the player skips their first-turn draw step. Default true. */
  onThePlay?: boolean;
  rng?: () => number;
}

/**
 * Run `trials` opening-hand simulations and aggregate land statistics.
 *
 * For expectedLandsByTurn we draw beyond the opening hand: from a single
 * shuffled library we take `handSize` for the opening hand and then reveal one
 * additional card per turn (skipping turn 1's draw when `onThePlay`), counting
 * lands cumulatively. Values are the mean across all trials.
 */
export function simulateMany(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  opts: SimulateOpts = {},
): SimSummary {
  const trials = opts.trials ?? 2000;
  const handSize = opts.handSize ?? 7;
  const maxTurn = opts.maxTurn ?? 10;
  const onThePlay = opts.onThePlay ?? true;
  const rng = opts.rng ?? Math.random;

  const library = expandLibrary(deck);

  // Precompute land-ness per copy once (indexed to the pre-shuffle library);
  // we build a boolean-returning lookup by name key to avoid repeat meta hits.
  const landByKey = new Map<string, boolean>();
  const landAt = (card: LibraryCard): boolean => {
    const cached = landByKey.get(card.key);
    if (cached !== undefined) return cached;
    const v = isLand(cardMeta(card.name, meta));
    landByKey.set(card.key, v);
    return v;
  };

  const landDistCounts = new Array<number>(handSize + 1).fill(0);
  let totalOpeningLands = 0;
  let keepable = 0;

  // Sum of cumulative lands seen by end of each turn, across trials.
  const turnLandSums = new Array<number>(maxTurn + 1).fill(0);

  for (let t = 0; t < trials; t++) {
    const shuffled = shuffle(library, rng);

    // Opening hand.
    let openingLands = 0;
    const openHandSize = Math.min(handSize, shuffled.length);
    for (let i = 0; i < openHandSize; i++) {
      if (landAt(shuffled[i])) openingLands++;
    }

    landDistCounts[Math.min(openingLands, handSize)]++;
    totalOpeningLands += openingLands;
    if (openingLands >= 2 && openingLands <= 5) keepable++;

    // Cumulative lands by turn. Turn 0 = opening hand.
    turnLandSums[0] += openingLands;
    let seen = openHandSize;
    let cumulativeLands = openingLands;
    for (let turn = 1; turn <= maxTurn; turn++) {
      // On the play the player does not draw on turn 1.
      const draws = onThePlay && turn === 1 ? 0 : 1;
      for (let d = 0; d < draws; d++) {
        if (seen < shuffled.length) {
          if (landAt(shuffled[seen])) cumulativeLands++;
          seen++;
        }
      }
      turnLandSums[turn] += cumulativeLands;
    }
  }

  const landDistribution = landDistCounts.map((c) => c / trials);
  const avgLands = totalOpeningLands / trials;
  const keepablePct = (keepable / trials) * 100;

  const atLeastLands = new Array<number>(handSize + 1).fill(0);
  for (let k = 0; k <= handSize; k++) {
    let acc = 0;
    for (let j = k; j <= handSize; j++) acc += landDistCounts[j];
    atLeastLands[k] = acc / trials;
  }

  const expectedLandsByTurn = turnLandSums.map((s) => s / trials);

  return {
    trials,
    landDistribution,
    avgLands,
    keepablePct,
    atLeastLands,
    expectedLandsByTurn,
  };
}

export interface ProbCardOpts {
  /**
   * Ignored. Retained only for backward-compatible call sites — the result is
   * now computed exactly (not via Monte-Carlo), so trial count is irrelevant.
   */
  trials?: number;
  handSize?: number;
  /**
   * Ignored. The exact computation is deterministic, so no rng is consulted.
   * Retained for signature compatibility with older Monte-Carlo callers.
   */
  rng?: () => number;
}

/**
 * EXACT probability that at least one copy of the target card (by normalized
 * key) appears in the opening hand, via the hypergeometric distribution:
 *   P(>=1) = hypergeometricAtLeast(librarySize, copiesOf(target), handSize, 1)
 *
 * The command zone is excluded from the library by `librarySize`/`copiesOf`.
 * `opts.handSize` is honored (default 7). `opts.trials` and `opts.rng` are
 * accepted for signature compatibility but ignored — this is no longer a
 * Monte-Carlo estimate.
 */
export function probCardInOpening(
  deck: Deck,
  targetKey: string,
  opts: ProbCardOpts = {},
): number {
  const handSize = opts.handSize ?? 7;
  const N = librarySize(deck);
  if (N === 0) return 0;
  const K = copiesOf(deck, targetKey);
  return hypergeometricAtLeast(N, K, handSize, 1);
}

/** Aggregate result of a London-mulligan Monte-Carlo run. */
export interface MulliganSummary {
  maxMulligans: number;
  /** index k = P(ending with a keepable hand allowed after k mulligans), k=0..maxMulligans */
  keepableByMulligans: number[];
  /** P(you have to mulligan at least once) */
  mulliganRate: number;
}

export interface MulliganOpts {
  trials?: number;
  handSize?: number;
  maxMulligans?: number;
  onThePlay?: boolean;
  rng?: () => number;
}

/**
 * London-mulligan analytics via Monte-Carlo.
 *
 * Under the London rule you always draw a fresh full hand (`handSize`, default
 * 7) on every mulligan; after keeping you'd bottom `k` cards, but that choice
 * does not affect the keep/mulligan decision, so each redraw is a clean
 * `handSize`-card draw. A hand is "keepable" when its land count lands in
 * [2, 5] — the same criterion `simulateMany` uses for `keepablePct`.
 *
 * `keepableByMulligans[k]` = fraction of trials that reached a keepable hand
 * within `k` mulligans (i.e. by the (k+1)th draw). It is monotonic
 * non-decreasing in `k`. `mulliganRate = 1 - keepableByMulligans[0]`.
 *
 * `onThePlay` is accepted for signature parity with the rest of the engine;
 * the London keep/mulligan decision does not depend on play/draw, so it does
 * not affect the result.
 */
export function mulliganAnalytics(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  opts: MulliganOpts = {},
): MulliganSummary {
  const trials = opts.trials ?? 3000;
  const handSize = opts.handSize ?? 7;
  const maxMulligans = opts.maxMulligans ?? 3;
  const rng = opts.rng ?? Math.random;
  void opts.onThePlay;

  const library = expandLibrary(deck);

  // Cache land-ness per copy key to avoid repeated meta lookups.
  const landByKey = new Map<string, boolean>();
  const landAt = (card: LibraryCard): boolean => {
    const cached = landByKey.get(card.key);
    if (cached !== undefined) return cached;
    const v = isLand(cardMeta(card.name, meta));
    landByKey.set(card.key, v);
    return v;
  };

  const isKeepable = (shuffled: LibraryCard[]): boolean => {
    const n = Math.min(handSize, shuffled.length);
    let lands = 0;
    for (let i = 0; i < n; i++) if (landAt(shuffled[i])) lands++;
    return lands >= 2 && lands <= 5;
  };

  // keptWithin[k] counts trials whose FIRST keepable draw happened by the
  // (k+1)th draw (i.e. within k mulligans).
  const keptWithin = new Array<number>(maxMulligans + 1).fill(0);

  for (let t = 0; t < trials; t++) {
    // Draw up to (maxMulligans + 1) fresh 7-card hands; stop at the first keep.
    for (let k = 0; k <= maxMulligans; k++) {
      const shuffled = shuffle(library, rng);
      if (isKeepable(shuffled)) {
        // Keepable by k mulligans -> also keepable for every k' >= k.
        for (let j = k; j <= maxMulligans; j++) keptWithin[j]++;
        break;
      }
    }
  }

  const keepableByMulligans = keptWithin.map((c) => c / trials);
  const mulliganRate = 1 - keepableByMulligans[0];

  return { maxMulligans, keepableByMulligans, mulliganRate };
}
