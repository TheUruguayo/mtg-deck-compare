import { useMemo, useState } from "react";
import type { Deck, DeckCard, ScryfallCard } from "../../types";
import { normalizeName } from "../../lib/normalize";
import {
  librarySize,
  mainboard,
  cardMeta,
  isLand,
  primaryType,
  type PrimaryType,
} from "../../lib/deck";
import {
  hypergeometricAtLeast,
  drawsForProbability,
  curveByDraws,
  comboAllPresent,
  comboByDraws,
} from "../../lib/probability";
import { CardTile } from "../CardTile";
import { InfoPanel } from "../InfoPanel";
import "./probability.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

type Mode = "key" | "combo" | "land";

const OPENING_HAND = 7;
const MAX_TURNS = 12;

/**
 * Human-friendly probability formatting so tiny (but non-zero) chances never
 * collapse to a misleading "0%".
 *  - p >= 0.1%  -> one decimal ("12.3%")
 *  - 0.01%..0.1% -> two significant figures ("0.024%")
 *  - 0..0.01%   -> "<0.01%"
 *  - exactly 0  -> "0%"
 */
function formatProb(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "0%";
  if (p >= 1) return "100%";
  if (p >= 0.001) return `${(p * 100).toFixed(1)}%`;
  if (p >= 0.0001) {
    const pctVal = p * 100; // between 0.01 and 0.1
    return `${pctVal.toPrecision(2)}%`;
  }
  return "<0.01%";
}

/** Cards seen by turn `t` given play/draw. Turn 0 = opening hand (7). */
function cardsSeenByTurn(turn: number, onDraw: boolean): number {
  if (turn <= 0) return OPENING_HAND;
  // On the play you skip your first draw step; on the draw you draw turn 1.
  return OPENING_HAND + (onDraw ? turn : turn - 1);
}

/** Turn (on the play, so no turn-1 draw) that a given cards-seen count reaches. */
function turnFromSeen(seen: number, onDraw: boolean): number {
  if (seen <= OPENING_HAND) return 0;
  return onDraw ? seen - OPENING_HAND : seen - OPENING_HAND + 1;
}

// ---------------------------------------------------------------------------
// Type filter chips (shared by both pickers)
// ---------------------------------------------------------------------------

type Filter =
  | "all"
  | "creature"
  | "spell"
  | "artifact"
  | "enchantment"
  | "planeswalker"
  | "land";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "creature", label: "Criaturas" },
  { id: "spell", label: "Hechizos" },
  { id: "artifact", label: "Artefactos" },
  { id: "enchantment", label: "Encantamientos" },
  { id: "planeswalker", label: "Planeswalkers" },
  { id: "land", label: "Tierras" },
];

/** Does a card's primary type match the selected filter chip? */
function matchesFilter(pt: PrimaryType, filter: Filter): boolean {
  switch (filter) {
    case "all":
      return true;
    case "creature":
      return pt === "Creature";
    case "spell":
      return pt === "Instant" || pt === "Sorcery";
    case "artifact":
      return pt === "Artifact";
    case "enchantment":
      return pt === "Enchantment";
    case "planeswalker":
      return pt === "Planeswalker";
    case "land":
      return pt === "Land";
  }
}

// ---------------------------------------------------------------------------
// Card multi-select picker
// ---------------------------------------------------------------------------

interface PickerProps {
  cards: DeckCard[];
  meta: Map<string, ScryfallCard>;
  selectedKeys: string[];
  onToggle: (key: string) => void;
  placeholder: string;
}

function CardPicker({
  cards,
  meta,
  selectedKeys,
  onToggle,
  placeholder,
}: PickerProps) {
  const [filter, setFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<Filter>("all");
  const selected = new Set(selectedKeys);

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = cards.filter((c) => {
      if (f && !c.name.toLowerCase().includes(f)) return false;
      if (typeFilter !== "all") {
        const pt = primaryType(cardMeta(c.name, meta));
        if (!matchesFilter(pt, typeFilter)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [cards, filter, typeFilter, meta]);

  return (
    <div className="prob-picker">
      <div className="prob-picker__chips" role="group" aria-label="Filtrar por tipo">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`prob-chip${typeFilter === f.id ? " is-active" : ""}`}
            aria-pressed={typeFilter === f.id}
            onClick={() => setTypeFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <input
        className="prob-picker__filter"
        type="text"
        value={filter}
        placeholder={placeholder}
        onChange={(e) => setFilter(e.target.value)}
      />
      <div className="prob-picker__list" role="listbox" aria-multiselectable>
        {filtered.length === 0 && (
          <div className="prob-picker__empty">Sin coincidencias</div>
        )}
        {filtered.map((c) => {
          const key = normalizeName(c.name);
          const on = selected.has(key);
          const card = cardMeta(c.name, meta);
          const cmc = card?.cmc;
          return (
            <button
              key={key}
              type="button"
              role="option"
              aria-selected={on}
              className={`prob-picker__item${on ? " is-selected" : ""}`}
              onClick={() => onToggle(key)}
            >
              <span className="prob-picker__check" aria-hidden>
                {on ? "✓" : ""}
              </span>
              {card?.imageUrl ? (
                <img
                  className="prob-picker__thumb"
                  src={card.imageUrl}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
              ) : (
                <span className="prob-picker__thumb prob-picker__thumb--empty" aria-hidden />
              )}
              <span className="prob-picker__name">{c.name}</span>
              {c.count > 1 && (
                <span className="prob-picker__copies">{c.count}x</span>
              )}
              {typeof cmc === "number" && (
                <span className="prob-picker__cmc">{cmc}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Chosen-cards strip (uses CardTile)
// ---------------------------------------------------------------------------

function ChosenStrip({
  keys,
  nameByKey,
  meta,
  onRemove,
}: {
  keys: string[];
  nameByKey: Map<string, string>;
  meta: Map<string, ScryfallCard>;
  onRemove: (key: string) => void;
}) {
  if (keys.length === 0) {
    return <p className="prob-hint">Elegí una o más cartas de la lista.</p>;
  }
  return (
    <div className="prob-chosen">
      {keys.map((k) => {
        const name = nameByKey.get(k) ?? k;
        return (
          <div className="prob-chosen__item" key={k}>
            <CardTile name={name} meta={meta} />
            <button
              type="button"
              className="prob-chosen__remove"
              onClick={() => onRemove(k)}
              aria-label={`Quitar ${name}`}
            >
              &times;
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mini bar chart of a probability curve
// ---------------------------------------------------------------------------

function CurveChart({ curve, label }: { curve: number[]; label: string }) {
  return (
    <div className="prob-chart" aria-label={label}>
      {curve.map((p, i) => (
        <div className="prob-chart__col" key={i} title={`${i}: ${formatProb(p)}`}>
          <div className="prob-chart__bar" style={{ height: `${p * 100}%` }} />
          <span className="prob-chart__x">{i}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Turn table — shows BOTH on-the-play and on-the-draw so the user can compare.
// ---------------------------------------------------------------------------

function TurnTable({
  probFor,
  header,
}: {
  /** Probability given a number of cards seen. */
  probFor: (cardsSeen: number) => number;
  header: string;
}) {
  const rows = [];
  for (let t = 0; t <= MAX_TURNS; t++) {
    const seenPlay = cardsSeenByTurn(t, false);
    const seenDraw = cardsSeenByTurn(t, true);
    rows.push({
      turn: t,
      // On turn 0 both see the opening 7; show a single value.
      seenLabel: t === 0 ? `${seenPlay}` : `${seenPlay} / ${seenDraw}`,
      pPlay: probFor(seenPlay),
      pDraw: probFor(seenDraw),
    });
  }
  return (
    <div className="prob-table-wrap">
      <table className="prob-table">
        <thead>
          <tr>
            <th>Turno</th>
            <th>Cartas vistas</th>
            <th>{header} (en el juego)</th>
            <th>{header} (en el sorteo)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.turn}>
              <td>{r.turn === 0 ? "Mano" : r.turn}</td>
              <td>{r.seenLabel}</td>
              <td className="prob-table__p">{formatProb(r.pPlay)}</td>
              <td className="prob-table__p">{formatProb(r.pDraw)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="prob-legend">
        <strong>En el juego</strong> = empezás vos y NO robás en tu turno 1.{" "}
        <strong>En el sorteo</strong> = empezás segundo y SÍ robás en el turno 1
        (una carta más).
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export function ProbabilityTab({ deck, meta }: Props) {
  const N = librarySize(deck);
  const cards = mainboard(deck);
  const [mode, setMode] = useState<Mode>("key");

  // name lookup by normalized key (first spelling wins).
  const nameByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of cards) {
      const k = normalizeName(c.name);
      if (k && !m.has(k)) m.set(k, c.name);
    }
    return m;
  }, [cards]);

  const copiesByKey = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) {
      const k = normalizeName(c.name);
      if (!k) continue;
      m.set(k, (m.get(k) ?? 0) + (c.count > 0 ? c.count : 1));
    }
    return m;
  }, [cards]);

  // --- Mode 1: key card / outs ---
  const [keySel, setKeySel] = useState<string[]>([]);
  const [wantK, setWantK] = useState(1);
  const K = useMemo(
    () => keySel.reduce((s, k) => s + (copiesByKey.get(k) ?? 0), 0),
    [keySel, copiesByKey],
  );
  const kClamped = Math.max(1, Math.min(wantK, Math.max(1, K)));

  const openingKey = hypergeometricAtLeast(N, K, OPENING_HAND, kClamped);
  const keyCurve = useMemo(
    () => curveByDraws(N, K, Math.min(N, OPENING_HAND + MAX_TURNS), kClamped),
    [N, K, kClamped],
  );
  const drawsFor90 = drawsForProbability(N, K, 0.9, kClamped);
  const keyNames = keySel.map((k) => nameByKey.get(k) ?? k);

  // --- Mode 2: combo ---
  const [comboSel, setComboSel] = useState<string[]>([]);
  const comboGroups = useMemo(
    () => comboSel.map((k) => copiesByKey.get(k) ?? 0),
    [comboSel, copiesByKey],
  );
  const comboValid =
    comboSel.length >= 2 && comboGroups.reduce((a, b) => a + b, 0) <= N;
  const openingCombo = comboValid
    ? comboAllPresent(comboGroups, N, OPENING_HAND)
    : 0;
  const comboCurve = useMemo(
    () =>
      comboValid
        ? comboByDraws(comboGroups, N, Math.min(N, OPENING_HAND + MAX_TURNS))
        : [],
    [comboValid, comboGroups, N],
  );
  const comboNames = comboSel.map((k) => nameByKey.get(k) ?? k);
  // First turn (on the play) where the combo crosses 10%.
  const comboTurn10 = useMemo(() => {
    if (!comboValid) return null;
    for (let seen = OPENING_HAND; seen <= N; seen++) {
      if (comboAllPresent(comboGroups, N, seen) >= 0.1) {
        return turnFromSeen(seen, false);
      }
    }
    return null;
  }, [comboValid, comboGroups, N]);

  // --- Mode 3: land drop ---
  const landK = useMemo(() => {
    let n = 0;
    for (const c of cards) {
      if (isLand(cardMeta(c.name, meta))) n += c.count > 0 ? c.count : 1;
    }
    return n;
  }, [cards, meta]);

  const toggle =
    (setter: React.Dispatch<React.SetStateAction<string[]>>) =>
    (key: string) =>
      setter((prev) =>
        prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key],
      );

  return (
    <div className="prob">
      <p className="tab-intro">
        Calculá qué tan probable es robar las cartas que te importan — para la
        mano inicial o para cierto turno.
      </p>

      <InfoPanel title="¿Cómo leer esto?">
        <p>
          Esta pestaña estima la <strong>probabilidad de robar ciertas cartas</strong>{" "}
          de tu mazo. Usa la <strong>distribución hipergeométrica</strong>: la mate
          exacta de sacar X cosas de una bolsa sin reponer (nunca volvés a meter la
          carta que sacaste).
        </p>
        <p>
          Para las cuentas, tu &laquo;bolsa&raquo; es{" "}
          <strong>N = tu mazo sin el comandante</strong> ({N} cartas), y la{" "}
          <strong>mano de apertura son 7 cartas</strong>. A partir de ahí, robás
          una carta por turno.
        </p>
        <p>
          Los porcentajes no cambian tu suerte: describen qué pasa &laquo;en
          promedio&raquo; si repetís la misma situación muchísimas veces.
        </p>
      </InfoPanel>

      <div className="prob-head">
        <div className="prob-modes" role="tablist">
          <button
            role="tab"
            aria-selected={mode === "key"}
            className={`prob-mode${mode === "key" ? " is-active" : ""}`}
            onClick={() => setMode("key")}
          >
            Carta clave
          </button>
          <button
            role="tab"
            aria-selected={mode === "combo"}
            className={`prob-mode${mode === "combo" ? " is-active" : ""}`}
            onClick={() => setMode("combo")}
          >
            Combo
          </button>
          <button
            role="tab"
            aria-selected={mode === "land"}
            className={`prob-mode${mode === "land" ? " is-active" : ""}`}
            onClick={() => setMode("land")}
          >
            Land drop
          </button>
        </div>
      </div>

      <p className="prob-meta">
        Biblioteca: <strong>{N}</strong> cartas (sin el comandante) &middot; mano
        inicial {OPENING_HAND}
      </p>

      {mode === "key" && (
        <div className="group group--info prob-panel">
          <h3 className="prob-panel__title">Carta clave / outs</h3>
          <p className="prob-intro-line">
            Para saber la chance de tener una carta puntual (o cualquiera de un
            grupo de cartas equivalentes = tus &laquo;outs&raquo;) para cierto
            turno.
          </p>
          <InfoPanel title="¿Qué es un «out»?">
            <p>
              Un <strong>out</strong> es cualquier carta que te sirve para lo que
              necesitás. Si tres cartas distintas cumplen la misma función (por
              ejemplo, tres formas de destruir una criatura), contalas juntas: el
              cálculo suma todas las copias y te dice la chance de tener{" "}
              <strong>al menos una</strong>.
            </p>
            <p>
              Elegí una o más cartas abajo. <strong>K</strong> es el total de copias
              de tus outs; <strong>k</strong> es cuántas de esas querés tener en la
              mano.
            </p>
          </InfoPanel>

          <CardPicker
            cards={cards}
            meta={meta}
            selectedKeys={keySel}
            onToggle={toggle(setKeySel)}
            placeholder="Buscar carta..."
          />
          <ChosenStrip
            keys={keySel}
            nameByKey={nameByKey}
            meta={meta}
            onRemove={toggle(setKeySel)}
          />
          <label className="prob-field">
            Cu&aacute;ntas quer&eacute;s (k):
            <input
              type="number"
              min={1}
              max={Math.max(1, K)}
              value={wantK}
              onChange={(e) => setWantK(Number(e.target.value) || 1)}
            />
          </label>

          {K > 0 ? (
            <>
              <p className="prob-headline">
                Mano inicial &mdash; P(&ge;{kClamped}):{" "}
                <span className="prob-headline__val">
                  {formatProb(openingKey)}
                </span>
              </p>
              <p className="readout">
                Tenés <strong>{formatProb(openingKey)}</strong> de abrir con al
                menos {kClamped} de{" "}
                <strong>
                  {keyNames.length === 1
                    ? keyNames[0]
                    : `${keyNames.length} cartas elegidas`}
                </strong>{" "}
                ({K} {K === 1 ? "copia" : "copias"} en {N} cartas).{" "}
                {Number.isFinite(drawsFor90)
                  ? `Para llegar a ~90% necesitás ver ~${drawsFor90} cartas (≈ ${
                      drawsFor90 <= OPENING_HAND
                        ? "mano inicial"
                        : `turno ${turnFromSeen(drawsFor90, false)} en el juego`
                    }).`
                  : "Llegar al 90% es imposible con esta cantidad de copias."}
              </p>
              <CurveChart
                curve={keyCurve}
                label="Probabilidad por cartas vistas"
              />
              <TurnTable
                header={`P(≥${kClamped})`}
                probFor={(seen) => hypergeometricAtLeast(N, K, seen, kClamped)}
              />
            </>
          ) : (
            <p className="readout readout--prompt">
              Elegí una o más cartas para ver la probabilidad.
            </p>
          )}
        </div>
      )}

      {mode === "combo" && (
        <div className="group group--gold prob-panel">
          <h3 className="prob-panel__title">Combo</h3>
          <p className="prob-intro-line">
            Para saber la chance de tener <strong>varias cartas distintas
            juntas</strong> (por ejemplo, las piezas de un combo) en la misma mano.
          </p>
          <InfoPanel title="¿Por qué el número de la mano inicial es tan chico?">
            <p>
              Acá pedimos tener <strong>todas</strong> las cartas elegidas al mismo
              tiempo. Como son varias cartas puntuales dentro de un mazo grande,
              juntarlas en las primeras 7 es muy poco probable — por eso el número de
              la mano inicial suele ser diminuto (pero casi nunca 0).
            </p>
            <p>
              Cuantos más turnos jugás, más cartas ves y más sube la chance. La tabla
              te muestra turno por turno cómo crece.
            </p>
          </InfoPanel>

          <CardPicker
            cards={cards}
            meta={meta}
            selectedKeys={comboSel}
            onToggle={toggle(setComboSel)}
            placeholder="Buscar carta..."
          />
          <ChosenStrip
            keys={comboSel}
            nameByKey={nameByKey}
            meta={meta}
            onRemove={toggle(setComboSel)}
          />

          {comboValid ? (
            <>
              <p className="prob-headline">
                Mano inicial &mdash; P(todas):{" "}
                <span className="prob-headline__val">
                  {formatProb(openingCombo)}
                </span>
              </p>
              <p className="readout">
                Tener las {comboSel.length} cartas juntas (
                <strong>{comboNames.join(", ")}</strong>) en la mano de apertura es{" "}
                <strong>{formatProb(openingCombo)}</strong> &mdash;{" "}
                {comboTurn10 === null
                  ? "es muy improbable incluso jugando muchos turnos."
                  : comboTurn10 === 0
                    ? "ya en la mano inicial superás el 10%."
                    : `recién en el turno ${comboTurn10} (en el juego) superás el 10%.`}{" "}
                Es tan chico porque son varias cartas puntuales dentro de un mazo
                grande.
              </p>
              <CurveChart
                curve={comboCurve}
                label="Probabilidad del combo por cartas vistas"
              />
              <TurnTable
                header="P(todas)"
                probFor={(seen) => comboAllPresent(comboGroups, N, seen)}
              />
            </>
          ) : (
            <p className="readout readout--prompt">
              Elegí al menos 2 cartas distintas para ver la probabilidad del combo.
            </p>
          )}
        </div>
      )}

      {mode === "land" && (
        <div className="group prob-panel">
          <h3 className="prob-panel__title">Land drop</h3>
          <p className="prob-intro-line">
            Para saber si vas a poder jugar una tierra cada turno sin quedarte
            corto.
          </p>
          <InfoPanel title="¿Qué es «no fallar tierra»?">
            <p>
              En Magic bajás como máximo <strong>una tierra por turno</strong>. Para
              seguir tu plan necesitás haber visto suficientes tierras: en el turno T
              querés tener al menos <strong>T tierras</strong> jugadas.
            </p>
            <p>
              &laquo;No fallar tierra&raquo; significa justamente eso — tener siempre
              una tierra para bajar. La tabla muestra la probabilidad de tener{" "}
              <strong>≥ T tierras</strong> para cada turno T.
            </p>
          </InfoPanel>
          <p className="readout">
            Tu mazo tiene <strong>{landK}</strong>{" "}
            {landK === 1 ? "tierra" : "tierras"} en {N} cartas. Abajo, la chance de
            no fallar tierra hasta cada turno (más verde = más seguro).
          </p>
          <div className="prob-table-wrap">
            <table className="prob-table">
              <thead>
                <tr>
                  <th>Turno</th>
                  <th>Cartas vistas</th>
                  <th>Tierras nec.</th>
                  <th>P (en el juego)</th>
                  <th>P (en el sorteo)</th>
                  <th>Veredicto</th>
                </tr>
              </thead>
              <tbody>
                {[1, 2, 3, 4, 5].map((t) => {
                  const seenPlay = cardsSeenByTurn(t, false);
                  const seenDraw = cardsSeenByTurn(t, true);
                  const pPlay = hypergeometricAtLeast(N, landK, seenPlay, t);
                  const pDraw = hypergeometricAtLeast(N, landK, seenDraw, t);
                  const ok = pPlay >= 0.85;
                  const meh = pPlay >= 0.65;
                  return (
                    <tr key={t}>
                      <td>{t}</td>
                      <td>
                        {seenPlay} / {seenDraw}
                      </td>
                      <td>{t}</td>
                      <td className="prob-table__p">{formatProb(pPlay)}</td>
                      <td className="prob-table__p">{formatProb(pDraw)}</td>
                      <td
                        className={
                          ok
                            ? "prob-verdict--good"
                            : meh
                              ? "prob-verdict--meh"
                              : "prob-verdict--bad"
                        }
                      >
                        {ok ? "Sólido" : meh ? "Justo" : "Riesgoso"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="prob-legend">
              <strong>En el juego</strong> = empezás vos y NO robás en tu turno 1.{" "}
              <strong>En el sorteo</strong> = empezás segundo y SÍ robás en el turno
              1 (una carta más). El veredicto usa la columna &laquo;en el
              juego&raquo;, que es el caso más exigente.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
