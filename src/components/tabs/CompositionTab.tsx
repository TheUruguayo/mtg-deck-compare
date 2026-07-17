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
import { InfoPanel } from "../InfoPanel";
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
  "protection",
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
  protection: "Protección",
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

  // Live values for the dynamic readout. All derived from the same engines the
  // visuals use, so they degrade gracefully while metadata is still loading
  // (lands/nonlands/tags stay 0 until cards are known, total is always exact).
  const knownCards = s.lands + s.nonlands;
  const landPct = knownCards > 0 ? Math.round((s.lands / knownCards) * 100) : 0;
  const rampCount = tagSummary.byTag.ramp.count;
  const drawCount = tagSummary.byTag.draw.count;
  const removalCount = tagSummary.byTag.removal.count;
  const totalDraw = tagSummary.totalDraw;
  const metaReady = knownCards > 0;

  return (
    <div className="comp">
      <p className="tab-intro">
        De qué está hecho tu mazo: curva de maná, colores, categorías y legalidad.
      </p>

      <InfoPanel title="¿Cómo leer esto?">
        <p>
          Esta pestaña te muestra la <strong>anatomía</strong> del mazo para que
          veas de un vistazo si está bien armado, sin tener que revisar carta por
          carta. Cada sección responde una pregunta:
        </p>
        <ul>
          <li>
            <strong>Curva de maná</strong>: ¿es rápido o lento? Cuánto cuesta, en
            promedio, jugar tus cartas.
          </li>
          <li>
            <strong>Tipos</strong>: ¿de qué está hecho? Qué proporción son
            criaturas, hechizos, tierras, etc.
          </li>
          <li>
            <strong>Balance de color</strong>: ¿vas a poder pagar tus cartas? Si
            tenés suficientes fuentes de cada color.
          </li>
          <li>
            <strong>Categorías</strong>: ¿qué sabe hacer? Cuántas cartas aceleran,
            roban, buscan, remueven, etc.
          </li>
          <li>
            <strong>Validación Commander</strong>: ¿es legal? Si respeta las reglas
            del formato Commander (solo aparece si cargaste un comandante).
          </li>
        </ul>
      </InfoPanel>

      {metaReady ? (
        <p className="readout">
          Este mazo tiene <strong>{s.totalCards}</strong> cartas: {s.lands} tierras
          ({landPct}%) y {s.nonlands} hechizos, con un maná promedio de{" "}
          <strong>{s.avgCmc.toFixed(1)}</strong>. Detectamos {rampCount} cartas de
          aceleración, {drawCount} de robo (que roban ~{totalDraw} cartas) y{" "}
          {removalCount} de remoción.
        </p>
      ) : (
        <p className="readout">
          Este mazo tiene <strong>{s.totalCards}</strong> cartas. Estamos cargando
          los datos de cada carta para calcular curva, colores y categorías…
        </p>
      )}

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
        <p className="comp-help">
          El <strong>maná</strong> es lo que pagás para jugar una carta; su costo
          total se llama <strong>mana value</strong> (columnas de 0 a 7+). Una
          curva concentrada a la izquierda = mazo más rápido y barato. Las tierras
          no se cuentan acá.
        </p>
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
        <p className="comp-help">
          Qué proporción del mazo es cada tipo de carta (criaturas, tierras,
          instantáneos, etc.). Te ayuda a ver, por ejemplo, si tenés suficientes
          criaturas o demasiadas tierras.
        </p>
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
        <InfoPanel title="¿Qué son pips y fuentes?">
          <p>
            Un <strong>pip</strong> es cada símbolo de color en el costo de una
            carta. Por ejemplo, un costo de <code>{"{U}{U}"}</code> son 2 pips
            azules: necesitás dos manás azules para jugarla.
          </p>
          <p>
            Una <strong>fuente</strong> es una carta que <em>produce</em> ese
            color (tierras, o artefactos/criaturas que dan maná, las famosas
            "rocas" y "dorks").
          </p>
          <p>
            La idea: para cada color, las fuentes deberían acompañar a los pips. Si
            tenés muchos pips de un color pero pocas fuentes, te vas a{" "}
            <strong>trabar de maná</strong> (no vas a poder pagar tus cartas). Te
            marcamos con ⚠ los colores flojos de fuentes.
          </p>
        </InfoPanel>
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
        <InfoPanel title="¿Qué significan estas categorías?">
          <p>
            Se detectan <strong>automáticamente</strong> leyendo el texto de cada
            carta (datos de Scryfall), así que puede colarse algún falso positivo o
            faltar alguna. Tomalo como una guía, no como algo exacto.
          </p>
          <ul>
            <li>
              <strong>Aceleración (ramp)</strong>: acelera tu maná para jugar cosas
              caras antes de tiempo.
            </li>
            <li>
              <strong>Robo</strong>: te hace robar cartas extra (más opciones en la
              mano).
            </li>
            <li>
              <strong>Tutores</strong>: buscan una carta específica en tu mazo.
            </li>
            <li>
              <strong>Remoción</strong>: destruye o exilia un objetivo puntual.
            </li>
            <li>
              <strong>Barridas (board wipe)</strong>: limpian el tablero de golpe
              (efecto masivo).
            </li>
            <li>
              <strong>Contrahechizos</strong>: cancelan un hechizo del rival.
            </li>
            <li>
              <strong>Recursión</strong>: recuperan cartas desde tu cementerio.
            </li>
          </ul>
          <p>
            <strong>"roba ~N cartas en total"</strong> es la suma estimada de cartas
            que roban todas tus cartas de robo juntas.
          </p>
        </InfoPanel>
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
          <p className="comp-help">
            En Commander el mazo debe cumplir dos reglas:{" "}
            <strong>singleton</strong> (una sola copia de cada carta, salvo las
            tierras básicas, que pueden repetirse) e{" "}
            <strong>identidad de color</strong> (todas las cartas tienen que estar
            dentro de los colores de tu comandante). Acá te avisamos si algo se
            sale de esas reglas.
          </p>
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
