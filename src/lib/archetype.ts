// Rule-based archetype detection and Command-Zone template-ratio analysis for
// EDH decks. Everything is derived from the composition engine (stats/curve/type
// breakdown) and the tag engine (summarizeTags). Pure functions, best-effort —
// these are directional signals for deck feedback, not a ban-list judge.

import type { Deck, ScryfallCard } from "../types";
import { cardMeta } from "./deck";
import { manaCurve, stats, typeBreakdown } from "./manacurve";
import { summarizeTags } from "./tags";

export type Archetype = "aggro" | "midrange" | "control" | "combo" | "tokens" | "ramp";

export interface ArchetypeResult {
  archetype: Archetype;
  /** Rough 0..1 confidence in the classification. */
  confidence: number;
  /** Short, human-readable reasons (Spanish) explaining the call. */
  reasons: string[];
}

/**
 * Detect a deck's broad archetype from simple, transparent rules:
 *  - tokens : lots of "create ... token" effects.
 *  - control: high interaction (removal + wipes + counters) with real counter
 *             magic and a heavier curve.
 *  - aggro  : low average CMC and a creature-dense nonland base.
 *  - combo  : an unusually high tutor count (assembles a line quickly).
 *  - ramp   : lots of ramp plus a heavy top-end.
 *  - midrange: the fallback when no single signal dominates.
 * The first matching rule wins (order encodes priority). Reasons are returned as
 * short Spanish strings suitable for direct display.
 */
export function detectArchetype(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): ArchetypeResult {
  const st = stats(deck, meta);
  const summary = summarizeTags(deck, meta);
  const types = typeBreakdown(deck, meta);
  const curve = manaCurve(deck, meta);

  const creatures = types.find((t) => t.type === "Creature")?.count ?? 0;
  const nonlands = st.nonlands > 0 ? st.nonlands : 1;
  const creaturePct = creatures / nonlands;
  const avgCmc = st.avgCmc;

  const removal = summary.byTag.removal.count;
  const boardwipe = summary.byTag.boardwipe.count;
  const counter = summary.byTag.counter.count;
  const interaction = removal + boardwipe + counter;
  const tutor = summary.byTag.tutor.count;
  const ramp = summary.byTag.ramp.count;
  const topEnd = curve
    .filter((b) => b.cmc >= 5)
    .reduce((sum, b) => sum + b.count, 0);

  // Count cards that generate tokens (copies-weighted).
  let tokens = 0;
  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    if (!card) continue;
    if (/create\b[^.]*\btoken/i.test(card.oracleText ?? "")) {
      tokens += Number.isFinite(line.count) && line.count > 0 ? line.count : 1;
    }
  }

  const pct = (x: number) => `${Math.round(x * 100)}%`;

  // 1) Tokens — a token-swarm plan is unmistakable when many cards make tokens.
  if (tokens >= 6) {
    return {
      archetype: "tokens",
      confidence: Math.min(0.9, 0.6 + tokens * 0.03),
      reasons: [`Genera muchos tokens (${tokens} cartas)`],
    };
  }

  // 2) Control — real counter magic plus dense interaction and a heavier curve.
  if (interaction >= 8 && counter >= 3) {
    const reasons = [
      `Mucha interacción (${interaction} piezas)`,
      `${counter} contrahechizos`,
    ];
    if (avgCmc >= 3) reasons.push(`Curva alta (CMC prom ${avgCmc.toFixed(1)})`);
    if (creaturePct < 0.35) reasons.push(`Pocas criaturas (${pct(creaturePct)})`);
    return {
      archetype: "control",
      confidence: Math.min(0.92, 0.6 + interaction * 0.02 + counter * 0.02),
      reasons,
    };
  }

  // 3) Aggro — low curve, creature-dense.
  if (avgCmc < 2.5 && creaturePct >= 0.5) {
    return {
      archetype: "aggro",
      confidence: Math.min(0.9, 0.6 + (2.5 - avgCmc) * 0.1 + creaturePct * 0.2),
      reasons: [
        `Curva baja (CMC prom ${avgCmc.toFixed(1)})`,
        `Base de criaturas alta (${pct(creaturePct)})`,
      ],
    };
  }

  // 4) Combo — an outsized tutor package points at assembling a line.
  if (tutor >= 6) {
    return {
      archetype: "combo",
      confidence: Math.min(0.85, 0.55 + tutor * 0.04),
      reasons: [`Muchos tutores (${tutor})`, "Busca ensamblar un combo"],
    };
  }

  // 5) Ramp — lots of acceleration into a heavy top-end.
  if (ramp >= 12 && topEnd >= 6) {
    return {
      archetype: "ramp",
      confidence: Math.min(0.88, 0.55 + ramp * 0.02 + topEnd * 0.02),
      reasons: [
        `Mucho ramp (${ramp} cartas)`,
        `Top-end pesado (${topEnd} cartas de CMC 5+)`,
      ],
    };
  }

  // 6) Fallback — balanced profile.
  return {
    archetype: "midrange",
    confidence: 0.5,
    reasons: [
      "Perfil equilibrado, sin una señal dominante",
      `CMC prom ${avgCmc.toFixed(1)}, ${pct(creaturePct)} criaturas`,
    ],
  };
}

export type RatioStatus = "ok" | "low" | "high";

export interface RatioRow {
  key: "ramp" | "draw" | "interaction" | "lands";
  label: string;
  /** How many the deck has (copies-weighted). */
  have: number;
  /** Human target band, e.g. "~10" or "37-39". */
  target: string;
  status: RatioStatus;
}

/** Classify `have` against an inclusive [low, high] band. */
function band(have: number, low: number, high: number): RatioStatus {
  if (have < low) return "low";
  if (have > high) return "high";
  return "ok";
}

/**
 * Compare the deck against the common "Command Zone" template for a 99-card EDH
 * deck: ~10 ramp, ~10 draw, ~10-12 interaction (removal + wipes + counters), and
 * ~37-39 lands. Returns one row per pillar flagged low / ok / high.
 */
export function templateRatios(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): RatioRow[] {
  const st = stats(deck, meta);
  const summary = summarizeTags(deck, meta);

  const ramp = summary.byTag.ramp.count;
  const draw = summary.byTag.draw.count;
  const interaction =
    summary.byTag.removal.count +
    summary.byTag.boardwipe.count +
    summary.byTag.counter.count;
  const lands = st.lands;

  return [
    { key: "ramp", label: "Ramp", have: ramp, target: "~10", status: band(ramp, 8, 13) },
    { key: "draw", label: "Robo", have: draw, target: "~10", status: band(draw, 8, 13) },
    {
      key: "interaction",
      label: "Interacción",
      have: interaction,
      target: "10-12",
      status: band(interaction, 9, 13),
    },
    {
      key: "lands",
      label: "Tierras",
      have: lands,
      target: "37-39",
      status: band(lands, 36, 40),
    },
  ];
}
