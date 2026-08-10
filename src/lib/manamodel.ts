// Monte-Carlo MANA model for Commander/EDH decks.
//
// Answers two related questions by simulating many random games:
//   1. How much mana can you expect to have available on each turn?
//   2. What is the probability you can actually PAY for a spell of a given mana
//      value (castability) on each turn?
//
// Pure module: no React, no I/O. All randomness flows through an injectable
// `rng` (defaults to Math.random) so tests can seed it for determinism.
//
// ---------------------------------------------------------------------------
// SIMPLIFICATIONS (this is an approximation, not a full rules engine):
//   * One land drop per turn, taken from any land currently in hand. Lands never
//     leave play, so mana is monotonic non-decreasing within a game.
//   * Every land contributes exactly 1 mana while in play (we do NOT model lands
//     that tap for multiple mana, enter tapped, or are color-restricted here —
//     this module is about the QUANTITY of mana, colors live in mana.ts).
//   * A drawn nonland mana producer (rock/dork) of mana value `c` is assumed to
//     come "online" from turn `max(drawnTurn, c) + 1` onward: you cannot use it
//     before you have drawn it, before you could pay its cost (≈ having `c`
//     lands, i.e. turn `c`), and it is summoning-sick / tapped out the turn it is
//     cast (hence the +1). Once online it contributes `producedMana.length` mana
//     every turn. We do NOT deduct its casting cost from that turn's mana pool.
//   * `doublerBonusPerTap` adds a flat bonus per ONLINE nonland source each turn,
//     a crude stand-in for Kinnan / mana-doubler effects (default 0 = ignored).
// These simplifications are intentional: the goal is fast, directional guidance.
// ---------------------------------------------------------------------------

import type { Deck, ScryfallCard } from "../types";
import { expandLibrary, isLand } from "./deck";
import { shuffle } from "./simulate";

export interface ManaByTurn {
  turn: number;
  /** Mean total mana available that turn across all trials. */
  expectedMana: number;
  /** Mean number of lands in play that turn across all trials. */
  expectedLandsInPlay: number;
}

export interface CastabilityPoint {
  turn: number;
  /** cmc bucket 1..7 → P(availableMana >= that cost) on this turn. */
  byCmc: Record<number, number>;
}

interface ModelOpts {
  maxTurn?: number;
  onThePlay?: boolean;
  trials?: number;
  doublerBonusPerTap?: number;
  rng?: () => number;
}

/** cmc buckets used for castability (1..7, where 7 means "7 or more mana"). */
const CMC_BUCKETS = [1, 2, 3, 4, 5, 6, 7] as const;

interface CardInfo {
  land: boolean;
  /** Mana value of the card (0 if unknown). */
  cmc: number;
  /** producedMana.length for a nonland producer, else 0. */
  produce: number;
}

function classify(
  key: string,
  meta: Map<string, ScryfallCard>,
  cache: Map<string, CardInfo>,
): CardInfo {
  const hit = cache.get(key);
  if (hit) return hit;
  const card = meta.get(key);
  const land = isLand(card);
  const cmc = card && Number.isFinite(card.cmc) ? Math.max(0, card.cmc as number) : 0;
  const produce = !land ? (card?.producedMana?.length ?? 0) : 0;
  const info: CardInfo = { land, cmc, produce };
  cache.set(key, info);
  return info;
}

/**
 * Compute expected mana + expected lands in play for each turn via Monte-Carlo.
 * Defaults: trials 1500, maxTurn 8, onThePlay true.
 */
export function expectedManaByTurn(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  opts?: ModelOpts,
): ManaByTurn[] {
  const { maxTurn, onThePlay, trials, doubler, rng, lib, cache } = setup(deck, opts);
  const manaSum = new Array<number>(maxTurn).fill(0);
  const landSum = new Array<number>(maxTurn).fill(0);

  for (let t = 0; t < trials; t++) {
    const g = runGame(lib, meta, cache, maxTurn, onThePlay, doubler, rng);
    for (let i = 0; i < maxTurn; i++) {
      manaSum[i] += g.mana[i];
      landSum[i] += g.lands[i];
    }
  }

  const out: ManaByTurn[] = [];
  for (let i = 0; i < maxTurn; i++) {
    out.push({
      turn: i + 1,
      expectedMana: manaSum[i] / trials,
      expectedLandsInPlay: landSum[i] / trials,
    });
  }
  return out;
}

/**
 * Fraction of trials where availableMana >= c on each turn, for c in 1..7.
 * Values are in [0, 1] and non-decreasing in turn (mana never decreases).
 */
export function castabilityByTurn(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
  opts?: ModelOpts,
): CastabilityPoint[] {
  const { maxTurn, onThePlay, trials, doubler, rng, lib, cache } = setup(deck, opts);
  // counts[turnIdx][bucket] = number of trials meeting the bucket cost.
  const counts: number[][] = Array.from({ length: maxTurn }, () =>
    new Array<number>(CMC_BUCKETS.length).fill(0),
  );

  for (let t = 0; t < trials; t++) {
    const g = runGame(lib, meta, cache, maxTurn, onThePlay, doubler, rng);
    for (let i = 0; i < maxTurn; i++) {
      for (let b = 0; b < CMC_BUCKETS.length; b++) {
        if (g.mana[i] >= CMC_BUCKETS[b]) counts[i][b]++;
      }
    }
  }

  const out: CastabilityPoint[] = [];
  for (let i = 0; i < maxTurn; i++) {
    const byCmc: Record<number, number> = {};
    for (let b = 0; b < CMC_BUCKETS.length; b++) {
      byCmc[CMC_BUCKETS[b]] = counts[i][b] / trials;
    }
    out.push({ turn: i + 1, byCmc });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shared setup + single-game runner (kept separate so both public functions
// share identical semantics and the RNG stream).
// ---------------------------------------------------------------------------

function setup(deck: Deck, opts?: ModelOpts) {
  return {
    maxTurn: Math.max(1, Math.floor(opts?.maxTurn ?? 8)),
    onThePlay: opts?.onThePlay ?? true,
    trials: Math.max(1, Math.floor(opts?.trials ?? 1500)),
    doubler: Number.isFinite(opts?.doublerBonusPerTap)
      ? (opts!.doublerBonusPerTap as number)
      : 0,
    rng: opts?.rng ?? Math.random,
    lib: expandLibrary(deck),
    cache: new Map<string, CardInfo>(),
  };
}

/**
 * Run a single simulated game. Returns per-turn `lands` (lands in play) and
 * `mana` (total available mana), each length `maxTurn`, both non-decreasing.
 */
function runGame(
  lib: { key: string }[],
  meta: Map<string, ScryfallCard>,
  cache: Map<string, CardInfo>,
  maxTurn: number,
  onThePlay: boolean,
  doubler: number,
  rng: () => number,
): { lands: number[]; mana: number[] } {
  const shuffled = shuffle(lib, rng);
  let idx = 0;
  const drawOne = (): CardInfo | undefined =>
    idx < shuffled.length ? classify(shuffled[idx++].key, meta, cache) : undefined;

  let landsInHand = 0;
  // Online turn + produced-mana amount for each drawn nonland producer.
  const producers: { online: number; produce: number }[] = [];

  const intake = (info: CardInfo | undefined, turn: number) => {
    if (!info) return;
    if (info.land) {
      landsInHand++;
    } else if (info.produce > 0) {
      producers.push({ online: Math.max(turn, info.cmc) + 1, produce: info.produce });
    }
  };

  // Opening hand (turn 0).
  for (let i = 0; i < 7; i++) intake(drawOne(), 0);

  let landsInPlay = 0;
  const lands: number[] = [];
  const mana: number[] = [];

  for (let turn = 1; turn <= maxTurn; turn++) {
    if (!(onThePlay && turn === 1)) intake(drawOne(), turn);
    if (landsInHand > 0) {
      landsInHand--;
      landsInPlay++;
    }
    let producerMana = 0;
    let onlineCount = 0;
    for (const p of producers) {
      if (p.online <= turn) {
        producerMana += p.produce;
        onlineCount++;
      }
    }
    const available = landsInPlay + producerMana + doubler * onlineCount;
    lands.push(landsInPlay);
    mana.push(available);
  }
  return { lands, mana };
}
