import { useMemo, useRef, useState } from "react";
import type { Deck, ScryfallCard } from "../../types";
import {
  stats,
  manaCurve,
  typeBreakdown,
  pipBalance,
  colorIdentityViolations,
  singletonViolations,
  type ColorLetter,
} from "../../lib/manacurve";
import {
  summarizeTags,
  type Tag,
  type RampKind,
  ALL_RAMP_KINDS,
} from "../../lib/tags";
import { simulateMany, mulliganAnalytics } from "../../lib/simulate";
import { castabilityByTurn } from "../../lib/manamodel";
import {
  detectArchetype,
  templateRatios,
  type Archetype,
} from "../../lib/archetype";
import { manaBaseHealth } from "../../lib/karsten";
import { analyzeCommander } from "../../lib/commander";
import { cardMeta } from "../../lib/deck";
import {
  commanderColors,
  colorSources,
  colorAvailability,
  type Color,
} from "../../lib/mana";
import { InfoPanel } from "../InfoPanel";
import "./report.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

const COLOR_ES: Record<Color, string> = {
  W: "Blanco",
  U: "Azul",
  B: "Negro",
  R: "Rojo",
  G: "Verde",
};

const TYPE_ES: Record<string, string> = {
  Creature: "Criaturas",
  Planeswalker: "Planeswalkers",
  Battle: "Batallas",
  Instant: "Instantáneos",
  Sorcery: "Conjuros",
  Artifact: "Artefactos",
  Enchantment: "Encantamientos",
  Land: "Tierras",
  Other: "Otros",
};

const TAG_ES: Record<Tag, string> = {
  ramp: "Aceleración (ramp)",
  draw: "Robo de cartas",
  tutor: "Tutores",
  removal: "Remoción",
  boardwipe: "Barridas (board wipe)",
  counter: "Contrahechizos",
  recursion: "Recursión",
  protection: "Protección",
  land: "Tierras",
};

/** Tags reported in the prompt, in a sensible reading order (land excluded). */
const PROMPT_TAGS: Tag[] = [
  "ramp",
  "draw",
  "tutor",
  "removal",
  "boardwipe",
  "counter",
  "recursion",
  "protection",
];

const ARCHETYPE_ES: Record<Archetype, string> = {
  aggro: "Agresivo (aggro)",
  midrange: "Midrange (equilibrado)",
  control: "Control",
  combo: "Combo",
  tokens: "Tokens (enjambre)",
  ramp: "Ramp (aceleración)",
};

const RAMP_KIND_ES: Record<RampKind, string> = {
  dork: "Dorks (criaturas de maná)",
  rock: "Rocks (artefactos de maná)",
  land: "Ramp de tierras",
  ritual: "Rituales",
  reducer: "Reductores de coste",
};

/** Human status label for a Command-Zone template ratio. */
const RATIO_STATUS_ES: Record<"ok" | "low" | "high", string> = {
  ok: "ok",
  low: "bajo",
  high: "alto",
};

/** Human status label for Karsten mana-base health. */
const KARSTEN_STATUS_ES: Record<"ok" | "low" | "veryLow", string> = {
  ok: "ok",
  low: "bajo",
  veryLow: "muy bajo",
};

type Tone = "ok" | "warn" | "neutral";
interface Verdict {
  tone: Tone;
  label: string;
  detail?: string;
}

function money(n: number): string {
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

// ---------------------------------------------------------------------------
// Pure prompt builder — kept out of the component for clarity + testability.
// ---------------------------------------------------------------------------

interface PromptInput {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
  s: ReturnType<typeof stats>;
  curve: ReturnType<typeof manaCurve>;
  types: ReturnType<typeof typeBreakdown>;
  pips: ReturnType<typeof pipBalance>;
  cmdColors: Color[];
  availability: ReturnType<typeof colorAvailability>;
  sim: ReturnType<typeof simulateMany>;
  tagSummary: ReturnType<typeof summarizeTags>;
  archetype: ReturnType<typeof detectArchetype>;
  ratios: ReturnType<typeof templateRatios>;
  manaHealth: ReturnType<typeof manaBaseHealth>;
  commanders: ReturnType<typeof analyzeCommander>;
  castability: ReturnType<typeof castabilityByTurn>;
  mulligan: ReturnType<typeof mulliganAnalytics>;
}

/** Format a commander's colored-pip map as e.g. "U×1, G×1". */
function pipsText(pips: Partial<Record<Color, number>>): string {
  const parts = (Object.keys(COLOR_ES) as Color[])
    .filter((c) => (pips[c] ?? 0) > 0)
    .map((c) => `${c}×${pips[c]}`);
  return parts.length > 0 ? parts.join(", ") : "sin pips de color";
}

export function buildPrompt(input: PromptInput): string {
  const {
    deck,
    meta,
    s,
    curve,
    types,
    pips,
    cmdColors,
    availability,
    sim,
    tagSummary,
    archetype,
    ratios,
    manaHealth,
    commanders,
    castability,
    mulligan,
  } = input;

  const commanderNames =
    (deck.commanders ?? []).map((c) => c.name).join(" + ") || "(ninguno indicado)";

  const L: string[] = [];

  // --- Rol / instrucción -----------------------------------------------------
  L.push(
    "Sos un experto en Magic: The Gathering, formato Commander/EDH. Analizá este mazo y decime, en concreto: ¿la base de maná y la curva están bien o me van a trancar? ¿qué cartas recortar y qué sumar? ¿el ramp/robo/remoción alcanzan? Dame un plan de mejoras priorizado.",
  );
  L.push("");

  // --- Datos ------------------------------------------------------------------
  L.push("## Datos del mazo");
  L.push(`- Nombre: ${deck.name}`);
  L.push(`- Comandante(s): ${commanderNames}`);
  L.push(
    `- Identidad de color: ${
      cmdColors.length > 0
        ? cmdColors.map((c) => `${c} (${COLOR_ES[c]})`).join(", ")
        : "incolora / no determinada"
    }`,
  );
  L.push(`- Total de cartas (mainboard): ${s.totalCards}`);
  L.push(`- Tierras: ${s.lands}`);
  L.push(`- No-tierras: ${s.nonlands}`);
  L.push(`- CMC promedio (no-tierras): ${s.avgCmc.toFixed(2)}`);
  L.push(`- Precio estimado: $${money(s.priceUsd)} USD`);
  L.push("");

  // --- Curva ------------------------------------------------------------------
  L.push("## Curva de maná (mana value: cantidad de no-tierras)");
  for (const b of curve) {
    L.push(`- ${b.label}: ${b.count}`);
  }
  L.push("");

  // --- Tipos ------------------------------------------------------------------
  L.push("## Distribución por tipo");
  for (const t of types) {
    L.push(`- ${TYPE_ES[t.type] ?? t.type}: ${t.count}`);
  }
  L.push("");

  // --- Pips vs fuentes --------------------------------------------------------
  L.push("## Pips por color vs fuentes de maná");
  L.push("(pips = símbolos de color pedidos; fuentes = cartas que producen ese color)");
  for (const p of pips) {
    if (p.pips === 0 && p.sources === 0) continue;
    L.push(`- ${p.color} (${COLOR_ES[p.color]}): ${p.pips} pips / ${p.sources} fuentes`);
  }
  L.push("");

  // --- Prob de color por turno ------------------------------------------------
  if (cmdColors.length > 0) {
    L.push("## Probabilidad de tener cada color por turno (turnos 1–4, on the play)");
    for (const color of cmdColors) {
      const perTurn = [1, 2, 3, 4]
        .map((turn) => {
          const point = availability.find((pt) => pt.turn === turn);
          const prob = point?.probByColor[color] ?? 0;
          return `T${turn} ${pct(prob)}`;
        })
        .join(", ");
      L.push(`- ${color} (${COLOR_ES[color]}): ${perTurn}`);
    }
    L.push("");
  }

  // --- Simulación -------------------------------------------------------------
  L.push(`## Simulación de manos de apertura (${sim.trials} manos, 7 cartas)`);
  L.push(`- Tierras promedio en la mano: ${sim.avgLands.toFixed(2)}`);
  L.push(`- Manos jugables (2–5 tierras): ${sim.keepablePct.toFixed(0)}%`);
  L.push(`- P(≥2 tierras): ${pct(sim.atLeastLands[2] ?? 0)}`);
  L.push(`- P(≥3 tierras): ${pct(sim.atLeastLands[3] ?? 0)}`);
  L.push("");

  // --- Categorías -------------------------------------------------------------
  L.push("## Categorías detectadas (heurística sobre el texto de las cartas)");
  for (const tag of PROMPT_TAGS) {
    L.push(`- ${TAG_ES[tag]}: ${tagSummary.byTag[tag].count}`);
  }
  L.push(`- Robo estimado total: ~${tagSummary.totalDraw} cartas`);
  L.push("");

  // --- Arquetipo --------------------------------------------------------------
  L.push("## Arquetipo detectado (heurística)");
  L.push(
    `- Arquetipo: ${ARCHETYPE_ES[archetype.archetype]} (confianza ${pct(
      archetype.confidence,
    )})`,
  );
  if (archetype.reasons.length > 0) {
    L.push("- Razones:");
    for (const r of archetype.reasons) L.push(`  - ${r}`);
  }
  L.push("");

  // --- Template (Command Zone) -----------------------------------------------
  L.push("## Template Command Zone (have vs objetivo)");
  L.push("(pilares recomendados para un mazo EDH de 99 cartas)");
  for (const row of ratios) {
    L.push(
      `- ${row.label}: ${row.have} / objetivo ${row.target} [${
        RATIO_STATUS_ES[row.status]
      }]`,
    );
  }
  L.push("");

  // --- Base de maná por color (Karsten) --------------------------------------
  if (manaHealth.length > 0) {
    L.push("## Base de maná por color (estilo Karsten)");
    L.push(
      "(have = fuentes que tenés; need = fuentes recomendadas; delta = have - need)",
    );
    for (const h of manaHealth) {
      L.push(
        `- ${h.color} (${COLOR_ES[h.color]}): have ${h.have} / need ${h.need} / delta ${
          h.delta >= 0 ? "+" : ""
        }${h.delta} [${KARSTEN_STATUS_ES[h.status]}] (${h.pips} pips en el mazo)`,
      );
    }
    L.push("");
  }

  // --- Desglose de ramp por tipo ---------------------------------------------
  L.push("## Desglose de ramp (por tipo)");
  for (const kind of ALL_RAMP_KINDS) {
    L.push(`- ${RAMP_KIND_ES[kind]}: ${tagSummary.rampByKind[kind]}`);
  }
  L.push("");

  // --- Comandante(s) ----------------------------------------------------------
  if (commanders.length > 0) {
    L.push("## Comandante(s) — perfil");
    for (const c of commanders) {
      L.push(`- ${c.name} (MV ${c.cmc}, pips: ${pipsText(c.pips)})`);
      if (c.isManaDoubler) {
        L.push(`  - Duplicador de maná (+${c.doublerBonus} por fuente)`);
      }
      if (c.activated) {
        L.push(
          `  - Habilidad activada: ${c.activated.costText} (MV ${c.activated.manaCost}) → ${c.activated.effect}`,
        );
      }
    }
    L.push("");
  }

  // --- Castabilidad por turno -------------------------------------------------
  L.push("## Castabilidad por turno (Monte-Carlo, on the play)");
  L.push("(P de tener maná suficiente para pagar un coste dado, en su turno objetivo)");
  for (const cost of [2, 3, 4]) {
    const point = castability.find((p) => p.turn === cost);
    const prob = point?.byCmc[cost] ?? 0;
    L.push(`- Coste ${cost} al turno ${cost}: ${pct(prob)}`);
  }
  L.push("");

  // --- Mulligan ---------------------------------------------------------------
  L.push("## Mulligan (regla de Londres, mano jugable = 2–5 tierras)");
  const keep = mulligan.keepableByMulligans;
  L.push(`- P(jugable) al primer intento (0 mulligans): ${pct(keep[0] ?? 0)}`);
  L.push(`- P(jugable) tras 1 mulligan: ${pct(keep[1] ?? 0)}`);
  L.push(`- P(jugable) tras 2 mulligans: ${pct(keep[2] ?? 0)}`);
  L.push(`- Tasa de mulligan (al menos 1): ${pct(mulligan.mulliganRate)}`);
  L.push("");

  // --- Listas por categoría (opcional) ---------------------------------------
  L.push("## Cartas por categoría (para que sepas qué hay)");
  for (const tag of PROMPT_TAGS) {
    const names = tagSummary.byTag[tag].names;
    if (names.length === 0) continue;
    L.push(`### ${TAG_ES[tag]} (${names.length})`);
    L.push(names.join(", "));
    L.push("");
  }

  // --- Lista completa ---------------------------------------------------------
  L.push("## Lista completa (mainboard)");
  for (const line of deck.cards) {
    const card = cardMeta(line.name, meta);
    const cmc = card && Number.isFinite(card.cmc) ? ` [MV ${card.cmc}]` : "";
    L.push(`- ${line.count}x ${line.name}${cmc}`);
  }

  return L.join("\n");
}

export function ReportTab({ deck, meta }: Props) {
  // ---- Engines (memoized on deck+meta) -------------------------------------
  const s = useMemo(() => stats(deck, meta), [deck, meta]);
  const curve = useMemo(() => manaCurve(deck, meta), [deck, meta]);
  const types = useMemo(() => typeBreakdown(deck, meta), [deck, meta]);
  const pips = useMemo(() => pipBalance(deck, meta), [deck, meta]);
  const tagSummary = useMemo(() => summarizeTags(deck, meta), [deck, meta]);
  const cmdColors = useMemo(() => commanderColors(deck, meta), [deck, meta]);
  const sources = useMemo(() => colorSources(deck, meta), [deck, meta]);
  const availability = useMemo(
    () => colorAvailability(deck, meta, { maxTurn: 6, onThePlay: true }),
    [deck, meta],
  );
  const sim = useMemo(
    () => simulateMany(deck, meta, { trials: 2000, maxTurn: 6, onThePlay: true }),
    [deck, meta],
  );
  const ciViolations = useMemo(
    () => colorIdentityViolations(deck, meta),
    [deck, meta],
  );
  const singletonBreaks = useMemo(() => singletonViolations(deck), [deck]);

  // New engine signals.
  const archetype = useMemo(() => detectArchetype(deck, meta), [deck, meta]);
  const ratios = useMemo(() => templateRatios(deck, meta), [deck, meta]);
  const manaHealth = useMemo(() => manaBaseHealth(deck, meta), [deck, meta]);
  const commanders = useMemo(() => analyzeCommander(deck, meta), [deck, meta]);
  const castability = useMemo(
    () =>
      castabilityByTurn(deck, meta, { maxTurn: 6, onThePlay: true, trials: 1500 }),
    [deck, meta],
  );
  const mulligan = useMemo(
    () =>
      mulliganAnalytics(deck, meta, {
        trials: 3000,
        maxMulligans: 2,
        onThePlay: true,
      }),
    [deck, meta],
  );

  const metaReady = s.lands + s.nonlands > 0;

  // ---- Rule-based verdicts --------------------------------------------------
  const verdicts = useMemo<Verdict[]>(() => {
    const out: Verdict[] = [];

    // Curva
    if (s.avgCmc < 2.6) {
      out.push({ tone: "ok", label: `Curva rápida (CMC ${s.avgCmc.toFixed(2)})` });
    } else if (s.avgCmc <= 3.3) {
      out.push({ tone: "neutral", label: `Curva media (CMC ${s.avgCmc.toFixed(2)})` });
    } else {
      out.push({
        tone: "warn",
        label: `Curva pesada (CMC ${s.avgCmc.toFixed(2)})`,
        detail: "puede trancarse temprano",
      });
    }

    // Tierras
    if (s.lands < 35) {
      out.push({
        tone: "warn",
        label: `Pocas tierras (${s.lands})`,
        detail: "EDH suele querer ~37–39",
      });
    } else if (s.lands <= 42) {
      out.push({ tone: "ok", label: `Cantidad de tierras ok (${s.lands})` });
    } else {
      out.push({
        tone: "neutral",
        label: `Muchas tierras (${s.lands})`,
        detail: "podés recortar alguna por ramp/robo",
      });
    }

    // Ramp
    const rampCount = tagSummary.byTag.ramp.count;
    if (rampCount < 8) {
      out.push({
        tone: "warn",
        label: `Poco ramp (${rampCount})`,
        detail: "EDH suele querer ~10",
      });
    } else {
      out.push({ tone: "ok", label: `Ramp ok (${rampCount})` });
    }

    // Robo
    const drawCount = tagSummary.byTag.draw.count;
    if (drawCount < 6) {
      out.push({
        tone: "warn",
        label: `Poco robo (${drawCount})`,
        detail: "sumá motores de cartas",
      });
    } else {
      out.push({ tone: "ok", label: `Robo ok (${drawCount})` });
    }

    // Colores — fuentes vs pips por color del comandante
    const pipByColor = new Map<ColorLetter, number>(
      pips.map((p) => [p.color, p.pips]),
    );
    const sourceByColor = new Map<Color, number>(
      sources.map((x) => [x.color, x.sources]),
    );
    for (const color of cmdColors) {
      const colorPips = pipByColor.get(color) ?? 0;
      const colorSrc = sourceByColor.get(color) ?? 0;
      if (colorPips <= 0) continue;
      const t3 = availability.find((pt) => pt.turn === 3)?.probByColor[color] ?? 0;
      if (colorSrc < colorPips / 3) {
        out.push({
          tone: "warn",
          label: `Fuentes de ${COLOR_ES[color]} bajas (${colorSrc} para ${colorPips} pips)`,
          detail: `P(${color}) al turno 3: ${pct(t3)}`,
        });
      } else {
        out.push({
          tone: "ok",
          label: `Fuentes de ${COLOR_ES[color]} ok (${colorSrc})`,
          detail: `P(${color}) al turno 3: ${pct(t3)}`,
        });
      }
    }

    // Manos jugables (de la simulación)
    if (metaReady) {
      if (sim.keepablePct < 60) {
        out.push({
          tone: "warn",
          label: `Manos jugables ${sim.keepablePct.toFixed(0)}%`,
          detail: "muchas manos con mal maná",
        });
      } else {
        out.push({ tone: "ok", label: `Manos jugables ${sim.keepablePct.toFixed(0)}%` });
      }
    }

    // ---- New engine signals (only once metadata is meaningfully loaded) ----
    if (metaReady) {
      // Arquetipo detectado
      out.push({
        tone: "neutral",
        label: `Arquetipo: ${ARCHETYPE_ES[archetype.archetype]} (conf ${pct(
          archetype.confidence,
        )})`,
        detail: archetype.reasons[0],
      });

      // Ratios del template (ramp / robo / interacción / tierras)
      for (const row of ratios) {
        const tone: Tone =
          row.status === "ok" ? "ok" : row.status === "low" ? "warn" : "neutral";
        out.push({
          tone,
          label: `Template · ${row.label}: ${row.have} (obj. ${row.target})`,
          detail: `estado ${RATIO_STATUS_ES[row.status]}`,
        });
      }

      // Base de maná Karsten — colores con déficit (o un ok global)
      const short = manaHealth.filter((h) => h.status !== "ok");
      if (short.length > 0) {
        for (const h of short) {
          out.push({
            tone: "warn",
            label: `Maná ${COLOR_ES[h.color]} corto (${h.have}/${h.need} fuentes)`,
            detail: `déficit ${h.delta} — ${KARSTEN_STATUS_ES[h.status]} (Karsten)`,
          });
        }
      } else if (manaHealth.length > 0) {
        out.push({
          tone: "ok",
          label: "Base de maná ok (Karsten)",
          detail: "todos los colores con fuentes suficientes",
        });
      }

      // Comandante: duplicador y/o habilidad activada
      for (const c of commanders) {
        if (c.isManaDoubler) {
          out.push({
            tone: "ok",
            label: `${c.name} duplica maná (+${c.doublerBonus})`,
            detail: "aprovechá fuentes de maná no-tierra",
          });
        }
        if (c.activated) {
          out.push({
            tone: "neutral",
            label: `${c.name}: habilidad activada`,
            detail: `${c.activated.costText} (MV ${c.activated.manaCost})`,
          });
        }
      }

      // Mano jugable tras mulligans
      const keep0 = mulligan.keepableByMulligans[0] ?? 0;
      const keep2 = mulligan.keepableByMulligans[2] ?? 0;
      out.push({
        tone: keep0 < 0.6 ? "warn" : "ok",
        label: `Mano jugable ${pct(keep0)} al primer intento`,
        detail: `sube a ${pct(keep2)} tras 2 mulligans`,
      });
    }

    // Legalidad
    const violations = ciViolations.length + singletonBreaks.length;
    if (violations > 0) {
      out.push({
        tone: "warn",
        label: `${violations} cartas fuera de identidad de color / singleton`,
        detail: "revisá la pestaña Composición",
      });
    } else if ((deck.commanders?.length ?? 0) > 0) {
      out.push({ tone: "ok", label: "Legal (singleton + identidad de color)" });
    }

    return out;
  }, [
    s,
    tagSummary,
    pips,
    sources,
    cmdColors,
    availability,
    sim,
    ciViolations,
    singletonBreaks,
    deck.commanders,
    metaReady,
    archetype,
    ratios,
    manaHealth,
    commanders,
    mulligan,
  ]);

  // ---- Prompt (memoized) ----------------------------------------------------
  const prompt = useMemo(
    () =>
      buildPrompt({
        deck,
        meta,
        s,
        curve,
        types,
        pips,
        cmdColors,
        availability,
        sim,
        tagSummary,
        archetype,
        ratios,
        manaHealth,
        commanders,
        castability,
        mulligan,
      }),
    [
      deck,
      meta,
      s,
      curve,
      types,
      pips,
      cmdColors,
      availability,
      sim,
      tagSummary,
      archetype,
      ratios,
      manaHealth,
      commanders,
      castability,
      mulligan,
    ],
  );

  // ---- Copy handling --------------------------------------------------------
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);

  async function copyPrompt() {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(prompt);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      // Fallback: select the textarea and use execCommand.
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.select();
        try {
          ok = document.execCommand("copy");
        } catch {
          ok = false;
        }
        el.setSelectionRange(0, 0);
        el.blur();
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <div className="report">
      <p className="tab-intro">
        Este tab resume tu mazo y te arma un texto listo para{" "}
        <strong>pegar en una IA</strong> (ChatGPT, Claude, etc.) y pedirle un
        análisis completo.
      </p>

      <InfoPanel title="¿Cómo funciona esto?">
        <p>
          Acá tenés dos cosas: primero unos <strong>veredictos rápidos</strong>{" "}
          sobre tu mazo (curva, tierras, ramp, robo, colores, legalidad) calculados
          con reglas simples; y después un <strong>prompt exportable</strong> que
          junta todos los números del mazo en un texto ordenado.
        </p>
        <p>
          Copiá ese prompt, pegalo en tu IA favorita y te va a devolver un informe
          detallado: qué recortar, qué sumar, si la base de maná aguanta, etc. Los
          veredictos de acá son <strong>heurísticas</strong> para orientarte; el
          análisis fino lo hace la IA con el texto que exportás.
        </p>
      </InfoPanel>

      {!metaReady && (
        <p className="readout">
          Todavía estamos cargando los datos de cada carta. Los veredictos y el
          prompt se completan a medida que llega la info de Scryfall.
        </p>
      )}

      {/* ---- Veredictos rápidos ---- */}
      <section className="group report-verdicts">
        <div className="group__header">
          <h3 className="group__title">Veredictos rápidos</h3>
        </div>
        <p className="report-disclaimer">
          Son reglas de dedo (heurísticas), no un veredicto definitivo. Sirven para
          detectar rápido lo que quizás quieras revisar.
        </p>
        <ul className="verdicts">
          {verdicts.map((v, i) => (
            <li className={`verdict verdict--${v.tone}`} key={`${v.label}-${i}`}>
              <span className="verdict__icon" aria-hidden>
                {v.tone === "warn" ? "⚠" : v.tone === "ok" ? "✓" : "•"}
              </span>
              <span className="verdict__text">
                {v.label}
                {v.detail && <span className="verdict__detail"> — {v.detail}</span>}
              </span>
            </li>
          ))}
          {verdicts.length === 0 && (
            <li className="report-empty">
              Sin datos suficientes todavía para evaluar el mazo.
            </li>
          )}
        </ul>
      </section>

      {/* ---- Exportar prompt ---- */}
      <section className="group group--info report-export">
        <div className="group__header">
          <h3 className="group__title">Prompt para IA</h3>
          <button
            type="button"
            className={`copy-btn${copied ? " copy-btn--done" : ""}`}
            onClick={copyPrompt}
          >
            {copied ? "✓ Copiado" : "Copiar prompt"}
          </button>
        </div>
        <p className="report-help">
          Texto listo para pegar en ChatGPT, Claude, Gemini o cualquier IA. Incluye
          datos del mazo, curva, colores, arquetipo, template Command Zone, base de
          maná (Karsten), perfil del comandante, castabilidad por turno, simulación
          de manos, mulligan, categorías y la lista completa.
        </p>
        <textarea
          ref={textareaRef}
          className="textarea report-textarea"
          readOnly
          value={prompt}
          rows={16}
          spellCheck={false}
          aria-label="Prompt exportable para analizar el mazo con una IA"
          onFocus={(e) => e.currentTarget.select()}
        />
        <p className="report-note">
          El análisis fino lo hace la IA con este texto. Los veredictos de arriba son
          heurísticas rápidas y pueden tener falsos positivos.
        </p>
      </section>
    </div>
  );
}
