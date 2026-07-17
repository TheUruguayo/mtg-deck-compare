import { useMemo, useState } from "react";
import type { Deck, ScryfallCard } from "../../types";
import { CardTile } from "../CardTile";
import {
  handStats,
  londonMulligan,
  simulateMany,
  probCardInOpening,
  type SimSummary,
} from "../../lib/simulate";
import type { LibraryCard } from "../../lib/deck";
import { InfoPanel } from "../InfoPanel";
import "./hands.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

const HAND_SIZE = 7;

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
    </div>
  );
}
