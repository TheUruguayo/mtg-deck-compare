import { useMemo, useState } from "react";
import type { Deck, ScryfallCard } from "../../types";
import { CardTile } from "../CardTile";
import {
  handStats,
  londonMulligan,
  simulateMany,
  probCardInOpening,
  mulliganAnalytics,
  type SimSummary,
} from "../../lib/simulate";
import {
  commanderColors,
  colorAvailability,
  applyLandWhatIf,
  COLORS,
  type Color,
} from "../../lib/mana";
import { manaCurve } from "../../lib/manacurve";
import type { LibraryCard } from "../../lib/deck";
import { InfoPanel } from "../InfoPanel";
import "./hands.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

const HAND_SIZE = 7;

/** Colores del comandante en castellano (rioplatense) + swatch WUBRG. */
const COLOR_NAME: Record<Color, string> = {
  W: "blanco",
  U: "azul",
  B: "negro",
  R: "rojo",
  G: "verde",
};
const COLOR_HEX: Record<Color, string> = {
  W: "#f5f0d8",
  U: "#4a90d9",
  B: "#6b6b7a",
  R: "#d9534f",
  G: "#4ca26a",
};

/** Turno máximo que graficamos en la sección de color. */
const MAX_TURN = 10;
/** Trials livianos para el what-if (rápido y suficientemente estable). */
const WHATIF_TRIALS = 1500;

/** Pequeño swatch de color WUBRG con su etiqueta. */
function ColorSwatch({ color }: { color: Color }) {
  return (
    <span className="hands__swatch-wrap">
      <span
        className="hands__swatch"
        style={{ background: COLOR_HEX[color] }}
        aria-hidden
      />
      {COLOR_NAME[color]}
    </span>
  );
}

function pct(p: number): string {
  return `${(p * 100).toFixed(0)}%`;
}

/**
 * HANDS tab: draw a single opening hand (with London mulligan), inspect it,
 * and run a Monte-Carlo simulation over many hands to see the land
 * distribution, keepable %, and how many lands you draw by each turn.
 */
export function HandsTab({ deck, meta }: Props) {
  const [mulligans, setMulligans] = useState(0);
  const [seed, setSeed] = useState(0); // bump to force a fresh draw
  const [onThePlay, setOnThePlay] = useState(true);
  const [trials, setTrials] = useState(2000);
  const [sim, setSim] = useState<SimSummary | null>(null);
  const [pickKey, setPickKey] = useState("");

  // Distinct card names for the picker (with normalized keys).
  const pickerOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: { name: string; key: string }[] = [];
    for (const c of deck.cards) {
      const key = c.name.split("//")[0].toLowerCase().replace(/\s+/g, " ").trim();
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ name: c.name, key });
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }, [deck.cards]);

  // The current single hand. Recomputed whenever mulligans/seed change.
  // seed is intentionally read so React re-derives on "Nueva mano".
  const hand: LibraryCard[] = useMemo(() => {
    void seed;
    return londonMulligan(deck, mulligans, HAND_SIZE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deck, mulligans, seed]);

  const stats = useMemo(() => handStats(hand, meta), [hand, meta]);
  const likelyMull = stats.lands <= 1 || stats.lands >= 6;

  const pickProb = useMemo(() => {
    if (!pickKey) return null;
    return probCardInOpening(deck, pickKey, { trials: 4000, handSize: HAND_SIZE });
  }, [deck, pickKey]);

  function newHand() {
    setMulligans(0);
    setSeed((s) => s + 1);
  }

  function mulligan() {
    setMulligans((m) => m + 1);
    setSeed((s) => s + 1);
  }

  function runSim() {
    setSim(
      simulateMany(deck, meta, {
        trials,
        handSize: HAND_SIZE,
        maxTurn: 10,
        onThePlay,
      }),
    );
  }

  const maxProb = sim
    ? Math.max(...sim.landDistribution, 0.0001)
    : 0.0001;

  // ---- Mulligan (regla de Londres) --------------------------------------
  // P(quedarte con una mano jugable) tras 0..3 mulligans. Memoizado para no
  // recomputar el Monte-Carlo en cada render; sólo depende del mazo, la meta
  // y play/draw (que el motor ignora para la decisión de keep, pero lo pasamos
  // para mantener paridad con el resto del tab).
  const mull = useMemo(
    () =>
      mulliganAnalytics(deck, meta, {
        trials: 3000,
        maxMulligans: 3,
        onThePlay,
      }),
    [deck, meta, onThePlay],
  );
  const mullMax = Math.max(...mull.keepableByMulligans, 0.0001);

  // ---- SECCIÓN 1: Probabilidad de color por turno ------------------------
  const cmdColors = useMemo(() => commanderColors(deck, meta), [deck, meta]);

  const colorCurve = useMemo(
    () =>
      cmdColors.length === 0
        ? []
        : colorAvailability(deck, meta, {
            maxTurn: MAX_TURN,
            onThePlay,
            colors: cmdColors,
          }),
    [deck, meta, onThePlay, cmdColors],
  );

  // Primer turno en que cada color cruza ~90% (o null si nunca lo hace).
  const firstNinety = useMemo(() => {
    const out: Partial<Record<Color, number>> = {};
    for (const color of cmdColors) {
      const hit = colorCurve.find((pt) => (pt.probByColor[color] ?? 0) >= 0.9);
      if (hit) out[color] = hit.turn;
    }
    return out;
  }, [colorCurve, cmdColors]);

  // Fila del turno 3 para el readout (o el último si el mazo es cortísimo).
  const turn3 =
    colorCurve.find((pt) => pt.turn === 3) ??
    colorCurve[colorCurve.length - 1];

  // ---- SECCIÓN 2: What-if afinar tierras ---------------------------------
  const whatIfPalette = cmdColors.length > 0 ? cmdColors : COLORS;
  const [wiColor, setWiColor] = useState<Color>(whatIfPalette[0] ?? "W");
  const [wiN, setWiN] = useState(3);

  // Si cambia el comandante y el color elegido ya no está en la paleta, caemos
  // al primero disponible (sin efectos: derivamos el color efectivo).
  const effColor: Color = whatIfPalette.includes(wiColor)
    ? wiColor
    : whatIfPalette[0] ?? "W";

  const whatIfDeck = useMemo(
    () => applyLandWhatIf(deck, meta, effColor, wiN),
    [deck, meta, effColor, wiN],
  );

  // ANTES vs DESPUÉS: sims livianas + curvas de color para el color elegido.
  const wiBefore = useMemo(
    () =>
      simulateMany(deck, meta, {
        trials: WHATIF_TRIALS,
        handSize: HAND_SIZE,
        maxTurn: MAX_TURN,
        onThePlay,
      }),
    [deck, meta, onThePlay],
  );
  const wiAfter = useMemo(
    () =>
      wiN === 0
        ? wiBefore
        : simulateMany(whatIfDeck, meta, {
            trials: WHATIF_TRIALS,
            handSize: HAND_SIZE,
            maxTurn: MAX_TURN,
            onThePlay,
          }),
    [whatIfDeck, meta, onThePlay, wiN, wiBefore],
  );

  const wiColorBefore = useMemo(
    () =>
      colorAvailability(deck, meta, {
        maxTurn: MAX_TURN,
        onThePlay,
        colors: [effColor],
      }),
    [deck, meta, onThePlay, effColor],
  );
  const wiColorAfter = useMemo(
    () =>
      wiN === 0
        ? wiColorBefore
        : colorAvailability(whatIfDeck, meta, {
            maxTurn: MAX_TURN,
            onThePlay,
            colors: [effColor],
          }),
    [whatIfDeck, meta, onThePlay, effColor, wiN, wiColorBefore],
  );

  const p3Before = wiColorBefore.find((pt) => pt.turn === 3)?.probByColor[effColor] ?? 0;
  const p3After = wiColorAfter.find((pt) => pt.turn === 3)?.probByColor[effColor] ?? 0;

  // Delta de curva de maná (nonlands por CMC) antes/después del swap.
  const curveBefore = useMemo(() => manaCurve(deck, meta), [deck, meta]);
  const curveAfter = useMemo(
    () => (wiN === 0 ? curveBefore : manaCurve(whatIfDeck, meta)),
    [whatIfDeck, meta, wiN, curveBefore],
  );
  const curveMax = Math.max(
    1,
    ...curveBefore.map((b) => b.count),
    ...curveAfter.map((b) => b.count),
  );

  return (
    <div className="hands">
      <p className="tab-intro">
        Simulá tus manos de apertura para ver qué tan seguido abrís jugable.
      </p>

      <InfoPanel title="¿Cómo leer esto?">
        <p>
          Tu <strong>mano de apertura</strong> son las 7 cartas con las que
          arrancás la partida (se roban del mazo barajado).
        </p>
        <p>
          <strong>Mulligan (regla de Londres):</strong> si la mano no te sirve,
          la devolvés al mazo, robás 7 cartas nuevas y después ponés{" "}
          <strong>N cartas abajo</strong> del mazo (N = cuántas veces hiciste
          mulligan: 1 mulligan = bajás 1 carta, 2 = bajás 2, etc.). Sirve para
          no arrancar con una mano intomable.
        </p>
        <p>
          <strong>On the play / on the draw:</strong> «on the play» = empezás
          vos y <em>no</em> robás en tu primer turno. «On the draw» = empezás
          segundo y sí robás en tu turno 1, así que ves una carta más.
        </p>
        <p>
          <strong>Mano «jugable» (2–5 tierras):</strong> es una heurística
          simple. Con muy pocas tierras (0–1) probablemente no puedas jugar tus
          cartas, y con demasiadas (6–7) te sobran; en ambos extremos suele
          convenir hacer mulligan. Entre 2 y 5 tierras la mano es «keepable»
          (te la podés quedar).
        </p>
        <p>
          El <strong>histograma</strong> muestra con qué frecuencia abrís con
          0, 1, 2… tierras (la banda dorada 2–5 es la jugable).{" "}
          <strong>«Tierras esperadas por turno»</strong> indica cuántas tierras
          vas acumulando en promedio si robás ~1 carta por turno.
        </p>
      </InfoPanel>

      {/* Controls */}
      <div className="group hands__controls">
        <div className="hands__control-row">
          <button className="hands__btn hands__btn--primary" onClick={newHand}>
            Nueva mano
          </button>
          <button className="hands__btn" onClick={mulligan}>
            Mulligan
          </button>
          {mulligans > 0 && (
            <span className="hands__mull-note">
              Mulligan #{mulligans} — bajá {mulligans}{" "}
              {mulligans === 1 ? "carta" : "cartas"}
            </span>
          )}
        </div>

        <div className="hands__control-row">
          <div
            className="hands__toggle"
            role="group"
            aria-label="Play or draw"
          >
            <button
              className={`hands__toggle-btn${onThePlay ? " is-active" : ""}`}
              onClick={() => setOnThePlay(true)}
              aria-pressed={onThePlay}
            >
              On the play
            </button>
            <button
              className={`hands__toggle-btn${!onThePlay ? " is-active" : ""}`}
              onClick={() => setOnThePlay(false)}
              aria-pressed={!onThePlay}
            >
              On the draw
            </button>
          </div>

          <label className="hands__trials">
            <span>Simular</span>
            <input
              type="number"
              min={100}
              max={100000}
              step={500}
              value={trials}
              onChange={(e) =>
                setTrials(Math.max(1, Number(e.target.value) || 0))
              }
            />
            <span>manos</span>
          </label>
          <button className="hands__btn hands__btn--primary" onClick={runSim}>
            Simular {trials.toLocaleString()} manos
          </button>
        </div>
      </div>

      {/* Single hand */}
      <div className="group">
        <div className="group__header">
          <h3 className="group__title">Mano inicial</h3>
          <div className="hands__chips">
            <span className="hands__chip">
              {stats.lands} {stats.lands === 1 ? "tierra" : "tierras"}
            </span>
            <span className="hands__chip hands__chip--info">
              CMC prom. {stats.avgCmc.toFixed(2)}
            </span>
          </div>
        </div>

        {likelyMull && (
          <p className="hands__warn">
            Probable mulligan: {stats.lands} tierras
            {stats.lands <= 1 ? " (pocas)" : " (demasiadas)"}.
          </p>
        )}

        <div className="hands__hand card-grid">
          {hand.map((c, i) => (
            <CardTile key={`${c.key}-${i}`} name={c.name} meta={meta} />
          ))}
        </div>

        <p className="hands__help">
          Los chips resumen la mano: «# tierras» es cuántas de las 7 cartas son
          tierras, y «CMC prom.» es el costo de maná promedio de la mano
          (cuánto maná cuestan las cartas, en promedio). Tocá «Mulligan» para
          devolverla y robar otras 7: por cada mulligan tendrás que dejar 1
          carta abajo del mazo.
        </p>
      </div>

      {/* Dynamic readout / hint for the simulation */}
      {sim ? (
        <p className="readout">
          En <strong>{sim.trials.toLocaleString()}</strong> manos simuladas
          abrís con <strong>{sim.avgLands.toFixed(2)}</strong> tierras en
          promedio; el <strong>{sim.keepablePct.toFixed(1)}%</strong> son
          jugables (2–5 tierras). Chance de abrir con ≥2 tierras:{" "}
          <strong>{(sim.atLeastLands[2] * 100).toFixed(1)}%</strong>; con ≥3:{" "}
          <strong>{(sim.atLeastLands[3] * 100).toFixed(1)}%</strong>.
        </p>
      ) : (
        <p className="readout">
          Tocá «Simular» para ver las estadísticas de miles de manos.
        </p>
      )}

      {/* Aggregate */}
      {sim && (
        <div className="group group--info">
          <div className="group__header">
            <h3 className="group__title">
              Simulación · {sim.trials.toLocaleString()} manos
            </h3>
          </div>

          {/* Land histogram */}
          <div className="hands__hist">
            {sim.landDistribution.map((p, lands) => {
              const keepable = lands >= 2 && lands <= 5;
              return (
                <div className="hands__hist-col" key={lands}>
                  <div className="hands__hist-track">
                    <div
                      className={`hands__hist-bar${
                        keepable ? " is-keepable" : ""
                      }`}
                      style={{ height: `${(p / maxProb) * 100}%` }}
                      title={`${lands} tierras: ${(p * 100).toFixed(1)}%`}
                    >
                      <span className="hands__hist-val">
                        {(p * 100).toFixed(0)}%
                      </span>
                    </div>
                  </div>
                  <span className="hands__hist-label">{lands}</span>
                </div>
              );
            })}
          </div>
          <p className="hands__hist-caption">
            P(#tierras en la mano inicial). La banda dorada (2–5) es jugable.
          </p>

          {/* Stat row */}
          <div className="hands__stats">
            <div className="hands__stat">
              <span className="hands__stat-num">
                {sim.avgLands.toFixed(2)}
              </span>
              <span className="hands__stat-label">Prom. de tierras</span>
            </div>
            <div className="hands__stat">
              <span className="hands__stat-num">
                {sim.keepablePct.toFixed(1)}%
              </span>
              <span className="hands__stat-label">Manos jugables (2–5)</span>
            </div>
            <div className="hands__stat">
              <span className="hands__stat-num">
                {(sim.atLeastLands[2] * 100).toFixed(1)}%
              </span>
              <span className="hands__stat-label">P(≥2 tierras)</span>
            </div>
            <div className="hands__stat">
              <span className="hands__stat-num">
                {(sim.atLeastLands[3] * 100).toFixed(1)}%
              </span>
              <span className="hands__stat-label">P(≥3 tierras)</span>
            </div>
          </div>

          {/* Lands by turn */}
          <div className="hands__byturn">
            <h4 className="hands__byturn-title">Tierras esperadas por turno</h4>
            <div className="hands__byturn-table" role="table">
              <div className="hands__byturn-row hands__byturn-row--head" role="row">
                {sim.expectedLandsByTurn.map((_, t) => (
                  <span key={t} role="columnheader">
                    T{t}
                  </span>
                ))}
              </div>
              <div className="hands__byturn-row" role="row">
                {sim.expectedLandsByTurn.map((v, t) => (
                  <span key={t} role="cell">
                    {v.toFixed(1)}
                  </span>
                ))}
              </div>
            </div>
            <p className="hands__hist-caption">
              Acumulado desde la mano inicial (T0), robando ~1 carta por turno
              {onThePlay ? " (sin robo en T1 por jugar primero)" : ""}.
            </p>
          </div>
        </div>
      )}

      {/* ================= Mulligan (regla de Londres) ===================== */}
      <div className="group group--info">
        <div className="group__header">
          <h3 className="group__title">Mulligan (regla de Londres)</h3>
        </div>

        <InfoPanel title="¿Cómo funciona el mulligan de Londres?">
          <p>
            Si tu mano de apertura no te sirve, hacés <strong>mulligan</strong>:
            devolvés las 7 cartas al mazo, barajás y{" "}
            <strong>robás 7 nuevas</strong>. La diferencia es que, por cada
            mulligan que hiciste, después ponés esa cantidad de cartas{" "}
            <strong>al fondo</strong> del mazo (1 mulligan = 1 carta al fondo, 2
            = 2, etc.). Así podés buscar una mejor mano, pero cada intento te
            deja con menos cartas para arrancar.
          </p>
          <p>
            Acá una mano cuenta como <strong>«jugable»</strong> si tiene entre{" "}
            <strong>2 y 5 tierras</strong> — la misma heurística que usa el
            resto del tab. Este análisis simula miles de secuencias de mulligan
            y mide con qué frecuencia terminás con una mano jugable tras 0, 1, 2
            o 3 mulligans.
          </p>
        </InfoPanel>

        <p className="readout">
          Con la primera mano tenés{" "}
          <strong>{pct(mull.keepableByMulligans[0])}</strong> de quedarte
          jugable; si mulligeás hasta 2 veces, sube a{" "}
          <strong>{pct(mull.keepableByMulligans[2])}</strong>. Tu chance de
          tener que mulliganear al menos una vez es{" "}
          <strong>{pct(mull.mulliganRate)}</strong>.
        </p>

        <div
          className="hands__mull-steps"
          role="img"
          aria-label="Probabilidad de quedar con mano jugable según cantidad de mulligans"
        >
          {mull.keepableByMulligans.map((p, k) => {
            const best = k === mull.keepableByMulligans.length - 1;
            const prev = k > 0 ? mull.keepableByMulligans[k - 1] : null;
            const delta = prev !== null ? p - prev : null;
            return (
              <div className="hands__mull-step" key={k}>
                <div className="hands__mull-track">
                  <div
                    className={`hands__mull-bar${best ? " is-best" : ""}`}
                    style={{ height: `${(p / mullMax) * 100}%` }}
                    title={`Tras ${k} mulligan${k === 1 ? "" : "s"}: ${(
                      p * 100
                    ).toFixed(1)}%`}
                  >
                    <span className="hands__mull-val">{pct(p)}</span>
                    {delta !== null && delta > 0.0005 && (
                      <span className="hands__mull-delta">
                        +{(delta * 100).toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
                <span className="hands__mull-label">
                  {k === 0 ? "mano inicial" : `${k} mull.`}
                </span>
              </div>
            );
          })}
        </div>
        <p className="hands__hist-caption">
          P(quedarte con una mano jugable de 2–5 tierras) según cuántos
          mulligans te permitas. Sube porque cada mulligan es otra chance de
          encontrar una mano jugable; la última barra (dorada) es el techo con
          hasta {mull.maxMulligans} mulligans.
        </p>
      </div>

      {/* Card picker */}
      <div className="group group--sub">
        <div className="group__header">
          <h3 className="group__title">Carta en la mano inicial</h3>
        </div>
        <div className="hands__control-row">
          <select
            className="hands__select"
            value={pickKey}
            onChange={(e) => setPickKey(e.target.value)}
          >
            <option value="">Elegí una carta…</option>
            {pickerOptions.map((o) => (
              <option key={o.key} value={o.key}>
                {o.name}
              </option>
            ))}
          </select>
          {pickProb !== null && (
            <span className="hands__chip hands__chip--info">
              P(en mano inicial): {(pickProb * 100).toFixed(1)}%
            </span>
          )}
        </div>
      </div>

      {/* ================= SECCIÓN 1: Probabilidad de color por turno ======= */}
      <div className="group group--info">
        <div className="group__header">
          <h3 className="group__title">Probabilidad de color por turno</h3>
        </div>

        <InfoPanel title="¿Qué es una «fuente» de color?">
          <p>
            Una <strong>fuente</strong> es una tierra que produce ese color de
            maná (por ejemplo, una Isla es fuente de <ColorSwatch color="U" />
            ). Los <strong>fetch y tutores de tierra</strong> (Evolving Wilds y
            similares) cuentan como una fuente flexible: pueden buscar la tierra
            del color que necesites.
          </p>
          <p>
            Importa muchísimo: si no tenés una fuente del color, no podés lanzar
            tus cartas de ese color. Quedarte sin un color se llama{" "}
            <strong>«color screw»</strong> y suele costar la partida. Este
            gráfico te dice qué chance tenés de tener <em>al menos una</em>{" "}
            fuente de cada color de tu comandante en cada turno.
          </p>
        </InfoPanel>

        {cmdColors.length === 0 ? (
          <p className="hands__help">
            Este mazo no tiene comandante (o no pudimos leer su identidad de
            color), así que no hay colores que analizar. Cargá un mazo de
            Commander con comandante para ver esta sección.
          </p>
        ) : (
          <>
            {turn3 && (
              <p className="readout">
                Para el turno 3{" "}
                {cmdColors.map((color, i) => (
                  <span key={color}>
                    {i > 0 && (i === cmdColors.length - 1 ? " y " : ", ")}
                    tenés{" "}
                    <strong>{pct(turn3.probByColor[color] ?? 0)}</strong> de
                    tener una fuente de <ColorSwatch color={color} />
                  </span>
                ))}
                .
              </p>
            )}

            <div className="hands__colortable" role="table">
              <div
                className="hands__colortable-row hands__colortable-row--head"
                role="row"
              >
                <span role="columnheader">Color</span>
                {colorCurve.map((pt) => (
                  <span key={pt.turn} role="columnheader">
                    T{pt.turn}
                  </span>
                ))}
              </div>
              {cmdColors.map((color) => (
                <div className="hands__colortable-row" role="row" key={color}>
                  <span role="rowheader" className="hands__colortable-name">
                    <ColorSwatch color={color} />
                  </span>
                  {colorCurve.map((pt) => {
                    const p = pt.probByColor[color] ?? 0;
                    return (
                      <span
                        key={pt.turn}
                        role="cell"
                        className={`hands__colortable-cell${
                          p >= 0.9 ? " is-safe" : ""
                        }`}
                        style={{
                          background: `color-mix(in srgb, ${COLOR_HEX[color]} ${Math.round(
                            p * 55,
                          )}%, transparent)`,
                        }}
                        title={`${COLOR_NAME[color]} · T${pt.turn}: ${(
                          p * 100
                        ).toFixed(1)}%`}
                      >
                        {pct(p)}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="hands__hist-caption">
              P(≥1 fuente del color) acumulada por turno. Las celdas resaltadas
              cruzan el ~90%.
            </p>

            <ul className="hands__color-notes">
              {cmdColors.map((color) => (
                <li key={color}>
                  {firstNinety[color] !== undefined ? (
                    <>
                      Tenés <ColorSwatch color={color} /> casi asegurado a
                      partir del <strong>turno {firstNinety[color]}</strong>.
                    </>
                  ) : (
                    <>
                      <ColorSwatch color={color} /> no llega al 90% dentro del
                      turno {MAX_TURN}: quizás te falten fuentes de este color.
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* ================= SECCIÓN 2: What-if — afinar tierras ============== */}
      <div className="group">
        <div className="group__header">
          <h3 className="group__title">What-if: afinar tierras</h3>
        </div>

        <InfoPanel title="¿Cómo funciona este simulador?">
          <p>
            Probá qué pasaría si <strong>cambiás</strong> algunas cartas de tu
            mazo por tierras básicas de un color. No <em>suma</em> cartas:{" "}
            <strong>recorta las N no-tierras más caras</strong> (las de mayor
            coste de maná) y las reemplaza por N tierras básicas, así el mazo
            queda del mismo tamaño y la comparación es justa.
          </p>
        </InfoPanel>

        <div className="hands__control-row">
          <label className="hands__trials">
            <span>Color</span>
            <select
              className="hands__select hands__select--sm"
              value={effColor}
              onChange={(e) => setWiColor(e.target.value as Color)}
            >
              {whatIfPalette.map((color) => (
                <option key={color} value={color}>
                  {COLOR_NAME[color]}
                </option>
              ))}
            </select>
          </label>

          <label className="hands__trials hands__trials--slider">
            <span>Cambiar</span>
            <input
              type="range"
              min={0}
              max={15}
              step={1}
              value={wiN}
              onChange={(e) => setWiN(Number(e.target.value))}
            />
            <input
              type="number"
              min={0}
              max={15}
              step={1}
              value={wiN}
              onChange={(e) =>
                setWiN(Math.min(15, Math.max(0, Number(e.target.value) || 0)))
              }
            />
            <span>
              no-tierra{wiN === 1 ? "" : "s"} por {COLOR_NAME[effColor]}
            </span>
          </label>
        </div>

        <p className="readout">
          {wiN === 0 ? (
            <>
              Movés el slider para cambiar hechizos por tierras de{" "}
              <ColorSwatch color={effColor} /> y ver el impacto acá.
            </>
          ) : (
            <>
              Cambiando <strong>{wiN}</strong> hechizo{wiN === 1 ? "" : "s"} por{" "}
              {wiN} <ColorSwatch color={effColor} />, tu promedio de tierras
              pasa de <strong>{wiBefore.avgLands.toFixed(2)}</strong> a{" "}
              <strong>{wiAfter.avgLands.toFixed(2)}</strong> y la chance de{" "}
              {COLOR_NAME[effColor]} en el turno 3 sube de{" "}
              <strong>{pct(p3Before)}</strong> a <strong>{pct(p3After)}</strong>
              .
            </>
          )}
        </p>

        {/* ANTES → DESPUÉS métricas */}
        <div className="hands__ba">
          <div className="hands__ba-metric">
            <span className="hands__ba-label">Prom. de tierras</span>
            <span className="hands__ba-values">
              <span className="hands__ba-before">
                {wiBefore.avgLands.toFixed(2)}
              </span>
              <span className="hands__ba-arrow" aria-hidden>
                →
              </span>
              <span className="hands__ba-after">
                {wiAfter.avgLands.toFixed(2)}
              </span>
            </span>
          </div>
          <div className="hands__ba-metric">
            <span className="hands__ba-label">Manos jugables (2–5)</span>
            <span className="hands__ba-values">
              <span className="hands__ba-before">
                {wiBefore.keepablePct.toFixed(1)}%
              </span>
              <span className="hands__ba-arrow" aria-hidden>
                →
              </span>
              <span className="hands__ba-after">
                {wiAfter.keepablePct.toFixed(1)}%
              </span>
            </span>
          </div>
          <div className="hands__ba-metric">
            <span className="hands__ba-label">
              P({COLOR_NAME[effColor]}) en T3
            </span>
            <span className="hands__ba-values">
              <span className="hands__ba-before">{pct(p3Before)}</span>
              <span className="hands__ba-arrow" aria-hidden>
                →
              </span>
              <span className="hands__ba-after">{pct(p3After)}</span>
            </span>
          </div>
        </div>

        {/* P(color) por turno: antes vs después (overlay) */}
        <div className="hands__wi-curve">
          <h4 className="hands__byturn-title">
            P({COLOR_NAME[effColor]}) por turno
          </h4>
          <div className="hands__colortable" role="table">
            <div
              className="hands__colortable-row hands__colortable-row--head"
              role="row"
            >
              <span role="columnheader" />
              {wiColorBefore.map((pt) => (
                <span key={pt.turn} role="columnheader">
                  T{pt.turn}
                </span>
              ))}
            </div>
            <div className="hands__colortable-row" role="row">
              <span role="rowheader" className="hands__colortable-name">
                antes
              </span>
              {wiColorBefore.map((pt) => (
                <span key={pt.turn} role="cell" className="hands__colortable-cell">
                  {pct(pt.probByColor[effColor] ?? 0)}
                </span>
              ))}
            </div>
            <div className="hands__colortable-row" role="row">
              <span role="rowheader" className="hands__colortable-name">
                después
              </span>
              {wiColorAfter.map((pt) => {
                const p = pt.probByColor[effColor] ?? 0;
                return (
                  <span
                    key={pt.turn}
                    role="cell"
                    className="hands__colortable-cell"
                    style={{
                      background: `color-mix(in srgb, ${COLOR_HEX[effColor]} ${Math.round(
                        p * 55,
                      )}%, transparent)`,
                    }}
                  >
                    {pct(p)}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Curva de maná: antes vs después */}
        <div className="hands__wi-curve">
          <h4 className="hands__byturn-title">Curva de maná (antes → después)</h4>
          <div className="hands__curve">
            {curveBefore.map((b, i) => {
              const after = curveAfter[i]?.count ?? 0;
              return (
                <div className="hands__curve-col" key={b.cmc}>
                  <div className="hands__curve-track">
                    <div
                      className="hands__curve-bar hands__curve-bar--before"
                      style={{ height: `${(b.count / curveMax) * 100}%` }}
                      title={`Antes · CMC ${b.label}: ${b.count}`}
                    />
                    <div
                      className="hands__curve-bar hands__curve-bar--after"
                      style={{ height: `${(after / curveMax) * 100}%` }}
                      title={`Después · CMC ${b.label}: ${after}`}
                    />
                  </div>
                  <span className="hands__hist-label">{b.label}</span>
                </div>
              );
            })}
          </div>
          <p className="hands__hist-caption">
            <span className="hands__legend hands__legend--before" /> antes
            {"   "}
            <span className="hands__legend hands__legend--after" /> después.
            Barras = cantidad de hechizos (no-tierras) por coste de maná.
          </p>
        </div>

        <p className="hands__help">
          Ojo: este simulador <strong>cambia, no suma</strong>. Recorta las{" "}
          {wiN} no-tierra{wiN === 1 ? "" : "s"} de mayor coste para no agrandar
          el mazo, así comparás manzanas con manzanas. Las sims usan{" "}
          {WHATIF_TRIALS.toLocaleString()} manos para que sea rápido.
        </p>
      </div>
    </div>
  );
}
