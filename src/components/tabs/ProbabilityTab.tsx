import { useMemo, useState } from "react";
import type { Deck, DeckCard, ScryfallCard } from "../../types";
import { normalizeName } from "../../lib/normalize";
import { librarySize, mainboard, cardMeta, isLand } from "../../lib/deck";
import {
  hypergeometricAtLeast,
  drawsForProbability,
  curveByDraws,
  comboAllPresent,
  comboByDraws,
} from "../../lib/probability";
import { CardTile } from "../CardTile";
import "./probability.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

type Mode = "key" | "combo" | "land";

const OPENING_HAND = 7;
const MAX_TURNS = 12;

function pct(p: number): string {
  return `${(p * 100).toFixed(1)}%`;
}

/** Cards seen by turn `t` given play/draw. Turn 0 = opening hand (7). */
function cardsSeenByTurn(turn: number, onDraw: boolean): number {
  if (turn <= 0) return OPENING_HAND;
  // On the play you skip your first draw step; on the draw you draw turn 1.
  return OPENING_HAND + (onDraw ? turn : turn - 1);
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
  const selected = new Set(selectedKeys);

  const filtered = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = f
      ? cards.filter((c) => c.name.toLowerCase().includes(f))
      : cards;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [cards, filter]);

  return (
    <div className="prob-picker">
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
          const cmc = cardMeta(c.name, meta)?.cmc;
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
        <div className="prob-chart__col" key={i} title={`${i}: ${pct(p)}`}>
          <div className="prob-chart__bar" style={{ height: `${p * 100}%` }} />
          <span className="prob-chart__x">{i}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Turn table (shared by key-card + combo modes)
// ---------------------------------------------------------------------------

function TurnTable({
  onDraw,
  probFor,
  header,
}: {
  onDraw: boolean;
  probFor: (cardsSeen: number) => number;
  header: string;
}) {
  const rows = [];
  for (let t = 0; t <= MAX_TURNS; t++) {
    const seen = cardsSeenByTurn(t, onDraw);
    rows.push({ turn: t, seen, p: probFor(seen) });
  }
  return (
    <table className="prob-table">
      <thead>
        <tr>
          <th>Turno</th>
          <th>Cartas vistas</th>
          <th>{header}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.turn}>
            <td>{r.turn === 0 ? "Mano" : r.turn}</td>
            <td>{r.seen}</td>
            <td className="prob-table__p">{pct(r.p)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------
// Main tab
// ---------------------------------------------------------------------------

export function ProbabilityTab({ deck, meta }: Props) {
  const N = librarySize(deck);
  const cards = mainboard(deck);
  const [mode, setMode] = useState<Mode>("key");
  const [onDraw, setOnDraw] = useState(false);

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
        <label className="prob-toggle">
          <input
            type="checkbox"
            checked={onDraw}
            onChange={(e) => setOnDraw(e.target.checked)}
          />
          {onDraw ? "On the draw" : "On the play"}
        </label>
      </div>

      <p className="prob-meta">
        Biblioteca: <strong>{N}</strong> cartas (sin el comandante) &middot; mano
        inicial {OPENING_HAND}
      </p>

      {mode === "key" && (
        <div className="group group--info prob-panel">
          <h3 className="prob-panel__title">Carta clave / outs</h3>
          <p className="prob-hint">
            Elegí una o más cartas que cuenten como el mismo &laquo;out&raquo;
            (se suman las copias). K = <strong>{K}</strong> copias.
          </p>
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
                <span className="prob-headline__val">{pct(openingKey)}</span>
              </p>
              <p className="prob-verdict">
                {Number.isFinite(drawsFor90)
                  ? `Para 90% necesitás ver ~${drawsFor90} cartas (≈ ${
                      drawsFor90 <= OPENING_HAND
                        ? "mano inicial"
                        : `turno ${
                            onDraw
                              ? drawsFor90 - OPENING_HAND
                              : drawsFor90 - OPENING_HAND + 1
                          }`
                    }).`
                  : "El 90% es inalcanzable con esta cantidad de copias."}
              </p>
              <CurveChart
                curve={keyCurve}
                label="Probabilidad por cartas vistas"
              />
              <TurnTable
                onDraw={onDraw}
                header={`P(≥${kClamped})`}
                probFor={(seen) =>
                  hypergeometricAtLeast(N, K, seen, kClamped)
                }
              />
            </>
          ) : (
            <p className="prob-hint">Elegí al menos una carta.</p>
          )}
        </div>
      )}

      {mode === "combo" && (
        <div className="group group--gold prob-panel">
          <h3 className="prob-panel__title">Combo</h3>
          <p className="prob-hint">
            Eleg&iacute; 2 o m&aacute;s cartas <strong>distintas</strong>. Cada
            una es un grupo con sus copias; calculamos P(tener{" "}
            <strong>todas</strong>).
          </p>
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
                <span className="prob-headline__val">{pct(openingCombo)}</span>
              </p>
              <CurveChart
                curve={comboCurve}
                label="Probabilidad del combo por cartas vistas"
              />
              <TurnTable
                onDraw={onDraw}
                header="P(todas)"
                probFor={(seen) => comboAllPresent(comboGroups, N, seen)}
              />
            </>
          ) : (
            <p className="prob-hint">
              Eleg&iacute; al menos 2 cartas distintas.
            </p>
          )}
        </div>
      )}

      {mode === "land" && (
        <div className="group prob-panel">
          <h3 className="prob-panel__title">Land drop</h3>
          <p className="prob-hint">
            Tierras detectadas en el mazo: <strong>{landK}</strong>. Probabilidad
            de <strong>no fallar tierra</strong> hasta el turno t (ver &ge;t
            tierras).
          </p>
          <table className="prob-table">
            <thead>
              <tr>
                <th>Turno</th>
                <th>Cartas vistas</th>
                <th>Tierras nec.</th>
                <th>P(&ge;t tierras)</th>
                <th>Veredicto</th>
              </tr>
            </thead>
            <tbody>
              {[1, 2, 3, 4, 5].map((t) => {
                const seen = cardsSeenByTurn(t, onDraw);
                const p = hypergeometricAtLeast(N, landK, seen, t);
                const ok = p >= 0.85;
                const meh = p >= 0.65;
                return (
                  <tr key={t}>
                    <td>{t}</td>
                    <td>{seen}</td>
                    <td>{t}</td>
                    <td className="prob-table__p">{pct(p)}</td>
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
        </div>
      )}
    </div>
  );
}
