import { useMemo } from "react";
import type { Deck, ScryfallCard } from "../../types";
import { analyzeCommander, type CommanderProfile } from "../../lib/commander";
import { colorAvailability, COLORS, type Color } from "../../lib/mana";
import {
  expectedManaByTurn,
  castabilityByTurn,
  type CastabilityPoint,
} from "../../lib/manamodel";
import { cardMeta } from "../../lib/deck";
import { CardTile } from "../CardTile";
import { InfoPanel } from "../InfoPanel";
import "./commander.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

// Modeling horizon + Monte-Carlo effort. Turns 1..8 cover the EDH "ramp into
// commander" window; 2000 trials keeps the sims stable but fast.
const MAX_TURN = 8;
const TRIALS = 2000;

/** WUBRG display hexes (from the shared design spec). */
const COLOR_HEX: Record<Color, string> = {
  W: "#f5f0d8",
  U: "#4a90d9",
  B: "#6b6b7a",
  R: "#d9534f",
  G: "#4ca26a",
};

const COLOR_NAME: Record<Color, string> = {
  W: "blanco",
  U: "azul",
  B: "negro",
  R: "rojo",
  G: "verde",
};

/** Compact percentage: integer for readable values, "0%"/"100%" at the ends. */
function pct(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "0%";
  if (p >= 0.995) return "100%";
  const v = p * 100;
  return v < 1 ? `${v.toFixed(1)}%` : `${Math.round(v)}%`;
}

function round1(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

/**
 * Castability of a spell of mana value `cmc` on a given turn, read from the
 * Monte-Carlo buckets (1..7, where 7 means "7+"). We cap at bucket 7, so a
 * commander with mana value > 7 is (slightly optimistically) modeled as "7+".
 * A 0-cost is always payable mana-wise.
 */
function castForCmc(cp: CastabilityPoint, cmc: number): number {
  if (cmc <= 0) return 1;
  const bucket = Math.min(7, Math.max(1, Math.ceil(cmc)));
  return cp.byCmc[bucket] ?? 0;
}

// ---------------------------------------------------------------------------
// Mana-cost display (generic + colored pips)
// ---------------------------------------------------------------------------

function ManaCost({
  pips,
  cmc,
}: {
  pips: Partial<Record<Color, number>>;
  cmc: number;
}) {
  const swatches: Color[] = [];
  for (const c of COLORS) {
    const n = pips[c] ?? 0;
    for (let i = 0; i < n; i++) swatches.push(c);
  }
  // Generic portion = mana value minus the colored pips we can name.
  const generic = Math.max(0, Math.round(cmc) - swatches.length);

  return (
    <span className="cmdr-cost" aria-label={`Costo de maná, valor ${cmc}`}>
      {generic > 0 && (
        <span className="cmdr-pip cmdr-pip--generic">{generic}</span>
      )}
      {swatches.map((c, i) => (
        <span
          key={`${c}-${i}`}
          className="cmdr-pip"
          style={{
            background: COLOR_HEX[c],
            color: c === "W" ? "#1a1600" : "#0e0f13",
          }}
          title={COLOR_NAME[c]}
        >
          {c}
        </span>
      ))}
      {generic === 0 && swatches.length === 0 && (
        <span className="cmdr-pip cmdr-pip--generic">0</span>
      )}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Turns-to-cast mini bar chart (P of being able to cast, per turn)
// ---------------------------------------------------------------------------

function CastChart({ rows }: { rows: { turn: number; pCast: number }[] }) {
  return (
    <div className="cmdr-chart" aria-label="Probabilidad de castear por turno">
      {rows.map((r) => (
        <div
          className="cmdr-chart__col"
          key={r.turn}
          title={`Turno ${r.turn}: ${pct(r.pCast)}`}
        >
          <div className="cmdr-chart__track">
            <div
              className="cmdr-chart__bar"
              style={{ height: `${Math.max(2, r.pCast * 100)}%` }}
            />
          </div>
          <span className="cmdr-chart__x">{r.turn}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Per-commander view model (all sims memoized together, no hooks in loops)
// ---------------------------------------------------------------------------

interface CastRow {
  turn: number;
  pColor: number;
  pMana: number;
  pCast: number;
}

interface DoublerRow {
  turn: number;
  before: number;
  after: number;
}

interface CommanderView {
  profile: CommanderProfile;
  reqColors: Color[];
  rows: CastRow[];
  turn50: number | null;
  turn90: number | null;
  hasMeta: boolean;
  doublerRows?: DoublerRow[];
  /** Turn from which the activated ability is payable ≥50% (null = never ≤8). */
  activatedFirstTurn?: number | null;
}

function buildViews(
  deck: Deck,
  meta: Map<string, ScryfallCard>,
): CommanderView[] {
  const profiles = analyzeCommander(deck, meta);

  // Color part: P(≥1 source of each required color) by turn. Computed once for
  // all five colors and reused per commander.
  const colorCurve = colorAvailability(deck, meta, {
    maxTurn: MAX_TURN,
    onThePlay: true,
    colors: COLORS,
  });
  const colorByTurn = new Map(colorCurve.map((p) => [p.turn, p.probByColor]));

  // Mana part: P(available mana ≥ mana value) by turn (deck-level, computed once).
  const castability = castabilityByTurn(deck, meta, {
    maxTurn: MAX_TURN,
    onThePlay: true,
    trials: TRIALS,
  });
  const castByTurn = new Map(castability.map((p) => [p.turn, p]));

  return profiles.map((profile): CommanderView => {
    const reqColors = Object.keys(profile.pips) as Color[];

    const rows: CastRow[] = [];
    for (let t = 1; t <= MAX_TURN; t++) {
      const probByColor = colorByTurn.get(t) ?? {};
      // P(all required colors present). Assumes color sources are INDEPENDENT
      // across colors — an approximation (a single dual land helps two colors),
      // so this tends to UNDER-estimate multicolor availability a bit.
      let pColor = 1;
      for (const col of reqColors) pColor *= probByColor[col] ?? 0;

      const cp = castByTurn.get(t);
      const pMana = cp ? castForCmc(cp, profile.cmc) : 0;

      // Combined = P(color) × P(maná). We treat "having the colors" and "having
      // enough total mana" as independent events (documented approximation).
      rows.push({ turn: t, pColor, pMana, pCast: pColor * pMana });
    }

    const turn50 = rows.find((r) => r.pCast >= 0.5)?.turn ?? null;
    const turn90 = rows.find((r) => r.pCast >= 0.9)?.turn ?? null;

    let doublerRows: DoublerRow[] | undefined;
    if (profile.isManaDoubler) {
      const before = expectedManaByTurn(deck, meta, {
        maxTurn: MAX_TURN,
        onThePlay: true,
        trials: TRIALS,
        doublerBonusPerTap: 0,
      });
      const after = expectedManaByTurn(deck, meta, {
        maxTurn: MAX_TURN,
        onThePlay: true,
        trials: TRIALS,
        doublerBonusPerTap: profile.doublerBonus,
      });
      doublerRows = before.map((b, i) => ({
        turn: b.turn,
        before: b.expectedMana,
        after: after[i]?.expectedMana ?? b.expectedMana,
      }));
    }

    let activatedFirstTurn: number | null | undefined;
    if (profile.activated) {
      const mc = profile.activated.manaCost;
      if (mc <= 0) {
        activatedFirstTurn = 1; // tap-only cost: no mana needed
      } else {
        activatedFirstTurn =
          castability.find((cp) => castForCmc(cp, mc) >= 0.5)?.turn ?? null;
      }
    }

    return {
      profile,
      reqColors,
      rows,
      turn50,
      turn90,
      hasMeta: !!cardMeta(profile.name, meta),
      doublerRows,
      activatedFirstTurn,
    };
  });
}

// ---------------------------------------------------------------------------
// Single commander block
// ---------------------------------------------------------------------------

function CommanderBlock({
  view,
  meta,
}: {
  view: CommanderView;
  meta: Map<string, ScryfallCard>;
}) {
  const { profile, reqColors, rows, turn50, turn90, hasMeta } = view;

  const colorList =
    reqColors.length > 0
      ? reqColors.map((c) => COLOR_NAME[c]).join(", ")
      : "ninguno (incoloro)";

  // Mid-game turn (6) for the doubler impact readout, falling back to the last.
  const doublerHighlight =
    view.doublerRows?.find((r) => r.turn === 6) ??
    view.doublerRows?.[view.doublerRows.length - 1];

  return (
    <section className="cmdr-block group">
      {/* --- Header: art + name + cost --- */}
      <div className="cmdr-head">
        <div className="cmdr-head__art">
          <CardTile name={profile.name} meta={meta} />
        </div>
        <div className="cmdr-head__info">
          <h3 className="cmdr-head__name">{profile.name}</h3>
          <div className="cmdr-head__cost">
            <ManaCost pips={profile.pips} cmc={profile.cmc} />
            <span className="cmdr-head__cmc">valor de maná {profile.cmc}</span>
          </div>
          <p className="cmdr-head__colors">
            Colores requeridos: <strong>{colorList}</strong>
          </p>
          {!hasMeta && (
            <p className="cmdr-head__warn">
              No encontramos metadata de esta carta: mostramos lo que se puede
              inferir del nombre. Los cálculos pueden ser incompletos.
            </p>
          )}
        </div>
      </div>

      {/* --- Turns to cast --- */}
      <div className="cmdr-section">
        <h4 className="cmdr-section__title">¿En qué turno lo bajás?</h4>
        <p className="readout">
          {turn50
            ? (
              <>
                Con este mazo, alrededor del <strong>turno {turn50}</strong> tenés{" "}
                <strong>≥50%</strong> de poder castear a {profile.name}
                {turn90 ? (
                  <>
                    , y del <strong>turno {turn90}</strong> en adelante llegás al{" "}
                    <strong>≥90%</strong>.
                  </>
                ) : (
                  <> (no llega al 90% dentro de los primeros {MAX_TURN} turnos).</>
                )}
              </>
            )
            : (
              <>
                Difícil: no alcanzás el <strong>50%</strong> de castearlo dentro de
                los primeros {MAX_TURN} turnos. Revisá tus fuentes de color y tu
                curva de maná.
              </>
            )}
        </p>

        <CastChart rows={rows} />

        <div className="cmdr-table-wrap">
          <table className="cmdr-table">
            <thead>
              <tr>
                <th>Turno</th>
                <th>P(colores)</th>
                <th>P(maná ≥ {profile.cmc})</th>
                <th>P(castear)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const good = r.pCast >= 0.9;
                const meh = r.pCast >= 0.5;
                return (
                  <tr key={r.turn}>
                    <td>{r.turn}</td>
                    <td>{pct(r.pColor)}</td>
                    <td>{pct(r.pMana)}</td>
                    <td
                      className={
                        good
                          ? "cmdr-verdict--good"
                          : meh
                            ? "cmdr-verdict--meh"
                            : "cmdr-verdict--bad"
                      }
                    >
                      {pct(r.pCast)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="cmdr-note">
          P(castear) = P(tener las fuentes de color) × P(tener maná suficiente
          para su valor de maná). Se asume independencia entre ambos y entre los
          colores (aproximación). &laquo;En el juego&raquo;: empezás vos.
        </p>
      </div>

      {/* --- Ability --- */}
      <div className="cmdr-section">
        <h4 className="cmdr-section__title">Habilidad del comandante</h4>

        {profile.isManaDoubler && view.doublerRows ? (
          <div className="cmdr-ability">
            <p className="cmdr-ability__lead">
              <span className="cmdr-tag cmdr-tag--doubler">Duplicador de maná</span>{" "}
              Multiplica tu maná de no-tierras: cada fuente (roca/dork) suma{" "}
              <strong>+{profile.doublerBonus}</strong> maná extra por vez que la
              tapeás.
            </p>
            {doublerHighlight && (
              <p className="readout">
                Con {profile.name} en juego, al <strong>turno {doublerHighlight.turn}</strong>{" "}
                tenés en promedio <strong>{round1(doublerHighlight.after)}</strong>{" "}
                maná (vs <strong>{round1(doublerHighlight.before)}</strong> sin él):{" "}
                <strong>
                  ≈ +{round1(doublerHighlight.after - doublerHighlight.before)}
                </strong>{" "}
                maná.
              </p>
            )}
            <div className="cmdr-table-wrap">
              <table className="cmdr-table">
                <thead>
                  <tr>
                    <th>Turno</th>
                    <th>Sin comandante</th>
                    <th>Con comandante</th>
                    <th>Δ maná</th>
                  </tr>
                </thead>
                <tbody>
                  {view.doublerRows.map((r) => (
                    <tr key={r.turn}>
                      <td>{r.turn}</td>
                      <td>{round1(r.before)}</td>
                      <td>{round1(r.after)}</td>
                      <td className="cmdr-verdict--good">
                        +{round1(r.after - r.before)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="cmdr-note">
              Maná esperado por turno (promedio de {TRIALS} simulaciones). El
              bono se aplica por cada fuente de no-tierra que ya esté &laquo;en
              línea&raquo; ese turno.
            </p>
          </div>
        ) : profile.activated ? (
          <div className="cmdr-ability">
            <p className="cmdr-ability__lead">
              <span className="cmdr-tag cmdr-tag--activated">
                Habilidad activada
              </span>{" "}
              Costo: <code>{profile.activated.costText}</code>
              {profile.activated.manaCost > 0
                ? ` (${profile.activated.manaCost} de maná)`
                : " (solo tapear, sin maná)"}
              .
            </p>
            <p className="cmdr-ability__effect">
              <strong>Efecto:</strong> {profile.activated.effect}
            </p>
            <p className="readout">
              {profile.activated.manaCost <= 0 ? (
                <>
                  No necesita maná: podés activarla apenas tengas al comandante en
                  juego y sin resumen de invocación.
                </>
              ) : view.activatedFirstTurn ? (
                <>
                  A partir del <strong>turno {view.activatedFirstTurn}</strong> tenés{" "}
                  <strong>≥50%</strong> de juntar los{" "}
                  {profile.activated.manaCost} maná para activarla.
                </>
              ) : (
                <>
                  Es cara: dentro de los primeros {MAX_TURN} turnos no llegás al{" "}
                  <strong>50%</strong> de poder pagar sus{" "}
                  {profile.activated.manaCost} maná.
                </>
              )}
            </p>
          </div>
        ) : (
          <p className="cmdr-empty-ability">
            No detectamos una habilidad relevante (duplicador de maná o activada
            con costo). Se comporta como un comandante &laquo;vanilla&raquo; a
            nivel de esta herramienta: mirá arriba sus estadísticas de costo y
            turno de bajada.
          </p>
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export function CommanderTab({ deck, meta }: Props) {
  const views = useMemo(() => buildViews(deck, meta), [deck, meta]);

  if (views.length === 0) {
    return (
      <div className="cmdr">
        <div className="empty-state">
          <div className="empty-state__card">
            <h3 className="empty-state__title">Sin comandante</h3>
            <p className="empty-state__text">
              Este mazo no tiene comandante detectado. Cargá un mazo con una línea{" "}
              <code>Commander</code> (Moxfield) o marcá la carta con el sufijo{" "}
              <code>*CMDR*</code> en tu lista.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cmdr">
      <p className="tab-intro">
        Todo sobre tu <strong>comandante</strong>: su costo, en qué turno lo
        podés bajar y qué tan grande es su habilidad.
      </p>

      <InfoPanel title="¿Cómo leer esto?">
        <p>
          El <strong>turno de bajada</strong> combina dos cosas: la probabilidad
          de tener las <strong>fuentes de color</strong> que pide su costo (con la
          hipergeométrica) y la de tener <strong>maná suficiente</strong> para su
          valor de maná (con una simulación Monte-Carlo de tu curva). Las
          multiplicamos asumiendo independencia.
        </p>
        <p>
          El análisis de la <strong>habilidad</strong> (si duplica maná o si es
          una habilidad activada, con su costo y efecto) es una{" "}
          <strong>aproximación heurística</strong>: se lee automáticamente del
          texto de reglas de la carta (oracle text). Puede errar en cartas con
          redacciones raras — usalo como guía, no como verdad absoluta.
        </p>
        <p>
          Los números salen de simular muchas partidas ({TRIALS} por cálculo),
          asumiendo una tierra por turno y que empezás vos (&laquo;en el
          juego&raquo;). Es orientativo, no un motor de reglas completo.
        </p>
      </InfoPanel>

      {views.length > 1 && (
        <p className="cmdr-partners">
          Este mazo tiene <strong>{views.length} comandantes</strong> (partners):
          se analiza uno por bloque.
        </p>
      )}

      {views.map((view, i) => (
        <CommanderBlock key={`${view.profile.name}-${i}`} view={view} meta={meta} />
      ))}
    </div>
  );
}
