import { useMemo, useState } from "react";
import type { Deck, ScryfallCard } from "../../types";
import { CardTile } from "../CardTile";
import {
  manaCurve,
  typeBreakdown,
  pipBalance,
  stats,
  colorIdentityViolations,
  singletonViolations,
  type ColorLetter,
} from "../../lib/manacurve";
import { summarizeTags, type Tag } from "../../lib/tags";
import "./composition.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
}

const COLOR_HEX: Record<ColorLetter, string> = {
  W: "#f5f0d8",
  U: "#4a90d9",
  B: "#6b6b7a",
  R: "#d9534f",
  G: "#4ca26a",
};
const COLOR_LABEL: Record<ColorLetter, string> = {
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

const TAG_ORDER: Tag[] = [
  "ramp",
  "draw",
  "tutor",
  "removal",
  "boardwipe",
  "counter",
  "recursion",
];
const TAG_ES: Record<Tag, string> = {
  ramp: "Aceleración (ramp)",
  draw: "Robo de cartas",
  tutor: "Tutores",
  removal: "Remoción",
  boardwipe: "Barridas (board wipe)",
  counter: "Contrahechizos",
  recursion: "Recursión",
  land: "Tierras",
};

function money(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function CompositionTab({ deck, meta }: Props) {
  const s = useMemo(() => stats(deck, meta), [deck, meta]);
  const curve = useMemo(() => manaCurve(deck, meta), [deck, meta]);
  const types = useMemo(() => typeBreakdown(deck, meta), [deck, meta]);
  const pips = useMemo(() => pipBalance(deck, meta), [deck, meta]);
  const tagSummary = useMemo(() => summarizeTags(deck, meta), [deck, meta]);
  const singletonBreaks = useMemo(() => singletonViolations(deck), [deck]);
  const ciViolations = useMemo(() => colorIdentityViolations(deck, meta), [deck, meta]);

  const hasCommanders = (deck.commanders?.length ?? 0) > 0;
  const typeTotal = types.reduce((sum, t) => sum + t.count, 0);
  const maxCurve = Math.max(1, ...curve.map((b) => b.count));
  const maxPip = Math.max(
    1,
    ...pips.flatMap((p) => [p.pips, p.sources]),
  );

  return (
    <div className="comp">
      {/* Stat header row */}
      <div className="comp-stats">
        <StatCard label="Cartas" value={String(s.totalCards)} />
        <StatCard label="Tierras" value={String(s.lands)} />
        <StatCard label="No-tierras" value={String(s.nonlands)} />
        <StatCard label="CMC prom." value={s.avgCmc.toFixed(2)} />
        <StatCard label="Precio (USD)" value={`$${money(s.priceUsd)}`} accent />
      </div>

      {/* Mana curve */}
      <section className="group comp-section">
        <div className="group__header">
          <h3 className="group__title">Curva de maná</h3>
        </div>
        <div className="curve">
          {curve.map((b) => (
            <div className="curve__col" key={b.cmc}>
              <span className="curve__count">{b.count}</span>
              <div
                className="curve__bar"
                style={{ height: `${(b.count / maxCurve) * 100}%` }}
                title={`CMC ${b.label}: ${b.count}`}
              />
              <span className="curve__label">{b.label}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Type breakdown */}
      <section className="group group--info comp-section">
        <div className="group__header">
          <h3 className="group__title">Tipos</h3>
        </div>
        <ul className="types">
          {types.map((t) => {
            const pct = typeTotal > 0 ? (t.count / typeTotal) * 100 : 0;
            return (
              <li className="types__row" key={t.type}>
                <span className="types__name">{TYPE_ES[t.type] ?? t.type}</span>
                <span className="types__track">
                  <span className="types__fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="types__val">
                  {t.count} <span className="types__pct">{pct.toFixed(0)}%</span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Pip vs source balance */}
      <section className="group group--gold comp-section">
        <div className="group__header">
          <h3 className="group__title">Balance de color</h3>
          <span className="comp-legend">
            <span className="comp-legend__item">
              <i className="comp-legend__dot comp-legend__dot--pip" /> pips
            </span>
            <span className="comp-legend__item">
              <i className="comp-legend__dot comp-legend__dot--src" /> fuentes
            </span>
          </span>
        </div>
        <div className="pips">
          {pips.map((p) => {
            const under = p.pips > 0 && p.sources < p.pips / 3;
            return (
              <div className="pips__row" key={p.color}>
                <span
                  className="pips__swatch"
                  style={{ background: COLOR_HEX[p.color] }}
                  title={COLOR_LABEL[p.color]}
                >
                  {p.color}
                </span>
                <div className="pips__bars">
                  <div className="pips__line">
                    <span
                      className="pips__bar pips__bar--pip"
                      style={{ width: `${(p.pips / maxPip) * 100}%` }}
                    />
                    <span className="pips__num">{p.pips}</span>
                  </div>
                  <div className="pips__line">
                    <span
                      className="pips__bar pips__bar--src"
                      style={{ width: `${(p.sources / maxPip) * 100}%` }}
                    />
                    <span className="pips__num">{p.sources}</span>
                  </div>
                </div>
                {under && (
                  <span className="pips__warn" title="Pocas fuentes para la demanda de pips">
                    ⚠ pocas fuentes
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Tag categories */}
      <section className="group group--unique comp-section">
        <div className="group__header">
          <h3 className="group__title">Categorías</h3>
          {tagSummary.totalDraw > 0 && (
            <span className="comp-note">roba ~{tagSummary.totalDraw} cartas en total</span>
          )}
        </div>
        <div className="tags">
          {TAG_ORDER.filter((t) => tagSummary.byTag[t].count > 0).map((tag) => (
            <TagBlock
              key={tag}
              tag={tag}
              label={TAG_ES[tag]}
              count={tagSummary.byTag[tag].count}
              names={tagSummary.byTag[tag].names}
              meta={meta}
            />
          ))}
          {TAG_ORDER.every((t) => tagSummary.byTag[t].count === 0) && (
            <p className="comp-empty">Sin categorías detectadas (¿faltan datos de cartas?).</p>
          )}
        </div>
      </section>

      {/* Commander validation */}
      {hasCommanders && (
        <section className="group comp-section comp-validation">
          <div className="group__header">
            <h3 className="group__title">Validación Commander</h3>
          </div>
          {singletonBreaks.length === 0 && ciViolations.length === 0 ? (
            <p className="comp-ok">✓ Mazo legal (singleton + identidad de color)</p>
          ) : (
            <div className="comp-warnings">
              {singletonBreaks.length > 0 && (
                <div className="comp-warn-block comp-warn-block--danger">
                  <h4>Singleton roto ({singletonBreaks.length})</h4>
                  <ul>
                    {singletonBreaks.map((c) => (
                      <li key={c.name}>
                        {c.name} <span className="comp-x">×{c.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {ciViolations.length > 0 && (
                <div className="comp-warn-block comp-warn-block--gold">
                  <h4>Fuera de identidad de color ({ciViolations.length})</h4>
                  <ul>
                    {ciViolations.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function StatCard({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={`comp-stat${accent ? " comp-stat--accent" : ""}`}>
      <span className="comp-stat__value">{value}</span>
      <span className="comp-stat__label">{label}</span>
    </div>
  );
}

function TagBlock({
  tag,
  label,
  count,
  names,
  meta,
}: {
  tag: Tag;
  label: string;
  count: number;
  names: string[];
  meta: Map<string, ScryfallCard>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`tagblock tagblock--${tag}`}>
      <button
        type="button"
        className="tagblock__head"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="tagblock__chev">{open ? "▾" : "▸"}</span>
        <span className="tagblock__name">{label}</span>
        <span className="tagblock__count">{count}</span>
      </button>
      {open && (
        <div className="tagblock__grid">
          {names.map((name) => (
            <CardTile key={name} name={name} meta={meta} />
          ))}
        </div>
      )}
    </div>
  );
}
