import type { ComparisonResult, Deck, ScryfallCard } from "../types";
import { normalizeName } from "../lib/normalize";
import { CardGroup } from "./CardGroup";
import { InfoPanel } from "./InfoPanel";

interface ComparisonViewProps {
  decks: Deck[];
  result: ComparisonResult;
  meta: Map<string, ScryfallCard>;
}

/** Unique card count of a deck, matched the same way the engine matches. */
function uniqueSize(deck: Deck): number {
  const seen = new Set<string>();
  for (const c of deck.cards) seen.add(normalizeName(c.name));
  return seen.size;
}

function pct(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * Full comparison view. Assumes decks[mainIndex] is the MAIN deck.
 * Layout:
 *   1. Overview — main deck + one overlap stat card per secondary deck.
 *   2. Común a todos los mazos (result.commonToAll).
 *   3. Comparación con {main} — per secondary deck intersection + overlap %.
 *   4. Cartas únicas por mazo (result.uniquePerDeck).
 */
export function ComparisonView({ decks, result, meta }: ComparisonViewProps) {
  const main = result.mainIndex;
  const mainDeck = decks[main];
  const sizes = decks.map(uniqueSize);
  const mainSize = sizes[main];

  const secondaries = decks
    .map((deck, i) => ({ deck, i }))
    .filter(({ i }) => i !== main);

  const commonPct = pct(result.commonToAll.length, mainSize);
  const shared = result.sharedWithMain;
  const coveragePct = pct(shared.length, mainSize);
  const missing = Math.max(0, mainSize - shared.length);
  const hasOthers = secondaries.length > 0;

  return (
    <div className="comparison">
      <p className="tab-intro">
        Compará tus mazos contra el <strong>mazo principal</strong> para ver qué
        cartas comparten y cuáles son exclusivas. Arrastrá un mazo al frente (en
        la tira de arriba) para volverlo el principal.
      </p>
      <InfoPanel>
        <p>
          El <strong>mazo principal</strong> es el primero de la tira de arriba.
          Todo se mide contra él:
        </p>
        <ul>
          <li>
            <strong>Ya tenés para armarlo</strong>: cartas del principal que
            aparecen en al menos uno de tus otros mazos (las que "ya tenés"
            repartidas). Es la <em>unión</em>, así que una carta que está en
            varios mazos cuenta una sola vez.
          </li>
          <li>
            <strong>Común a todos los mazos</strong>: cartas que están en{" "}
            <em>todos</em> los mazos a la vez.
          </li>
          <li>
            <strong>Comparación con el principal</strong>: por cada otro mazo,
            cuántas cartas comparte con el principal (y qué % representa).
          </li>
          <li>
            <strong>Cartas únicas por mazo</strong>: las que solo tiene ese mazo
            y ningún otro.
          </li>
        </ul>
        <p>
          El botón <strong>Copiar</strong> de cada panel exporta esa lista como{" "}
          <code>1 Carta</code> por línea, lista para importar.
        </p>
      </InfoPanel>

      {/* 1. Overview -------------------------------------------------------- */}
      <section className="overview">
        <div className="overview__main">
          <span className="overview__eyebrow">Mazo principal</span>
          <h2 className="overview__deck">{mainDeck.name}</h2>
          <span className="overview__size">{mainSize} cartas únicas</span>
          {hasOthers && (
            <div className="coverage">
              <div className="coverage__figure">
                <span className="coverage__num">{shared.length}</span>
                <span className="coverage__den">/ {mainSize}</span>
              </div>
              <span className="coverage__label">
                ya las tenés repartidas en tus otros mazos ({coveragePct}%)
              </span>
              <div className="overlap overlap--sm">
                <div
                  className="overlap__bar overlap__bar--gold"
                  style={{ width: `${coveragePct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="overview__stats">
          {secondaries.map(({ deck, i }) => {
            const shared = result.intersectionWithMain[i]?.length ?? 0;
            const p = pct(shared, mainSize);
            return (
              <div className="statcard" key={deck.id}>
                <span className="statcard__name" title={deck.name}>
                  {deck.name}
                </span>
                <span className="statcard__pct">{p}%</span>
                <span className="statcard__detail">
                  {shared} de {mainSize} en común
                </span>
                <div className="overlap overlap--sm">
                  <div className="overlap__bar" style={{ width: `${p}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Ya tenés para armar el principal (unión) ----------------------- */}
      {hasOthers && (
        <div className="comparison__section">
          <h2 className="comparison__section-title">
            Ya tenés para armar {mainDeck.name}
          </h2>
          <CardGroup
            title="Cartas del principal presentes en algún otro mazo"
            accent="gold"
            cards={shared}
            count={shared.length}
            statLabel={
              <>
                {coveragePct}% del principal · faltan {missing}
              </>
            }
            pct={coveragePct}
            meta={meta}
            emptyText="Ninguna carta del principal está en tus otros mazos todavía."
          />
        </div>
      )}

      {/* 3. Común a todos --------------------------------------------------- */}
      <div className="comparison__section">
        <h2 className="comparison__section-title">Común a todos los mazos</h2>
        <CardGroup
          title={`En los ${decks.length} mazos`}
          accent="gold"
          cards={result.commonToAll}
          count={result.commonToAll.length}
          statLabel={`${commonPct}% del principal`}
          pct={commonPct}
          meta={meta}
          emptyText="Ninguna carta aparece en todos los mazos a la vez."
        />
      </div>

      {/* 3. Comparación con el principal ------------------------------------ */}
      <div className="comparison__section">
        <h2 className="comparison__section-title">
          Comparación con {mainDeck.name}
        </h2>
        {secondaries.map(({ deck, i }) => {
          const cards = result.intersectionWithMain[i] ?? [];
          const p = pct(cards.length, mainSize);
          const pDeck = pct(cards.length, sizes[i]);
          return (
            <CardGroup
              key={deck.id}
              accent="info"
              title={deck.name}
              cards={cards}
              count={cards.length}
              statLabel={
                <>
                  {p}% del principal · {pDeck}% de este mazo
                </>
              }
              pct={p}
              meta={meta}
              emptyText="No comparte ninguna carta con el mazo principal."
            />
          );
        })}
      </div>

      {/* 4. Cartas únicas por mazo ------------------------------------------ */}
      <div className="comparison__section">
        <h2 className="comparison__section-title">Cartas únicas por mazo</h2>
        <div className="subgroup-list">
          {decks.map((deck, i) => {
            const cards = result.uniquePerDeck[i] ?? [];
            const p = pct(cards.length, sizes[i]);
            const isMain = i === main;
            return (
              <CardGroup
                key={deck.id}
                variant="subgroup"
                accent="unique"
                title={
                  isMain ? (
                    <>
                      {deck.name} <span className="tag">principal</span>
                    </>
                  ) : (
                    deck.name
                  )
                }
                cards={cards}
                count={cards.length}
                statLabel={`${p}% exclusivas`}
                pct={p}
                meta={meta}
                emptyText="No tiene cartas exclusivas: todas están en algún otro mazo."
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
