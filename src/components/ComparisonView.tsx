import type { ComparisonResult, Deck, ScryfallCard } from "../types";
import { CardGroup } from "./CardGroup";

interface ComparisonViewProps {
  decks: Deck[];
  result: ComparisonResult;
  meta: Map<string, ScryfallCard>;
}

/**
 * Full comparison view. Assumes decks[0] is the MAIN deck (mainIndex === 0).
 * Sections:
 *   a) Común a todos los mazos (result.commonToAll)
 *   b) Per secondary deck: intersection with the main deck
 *   c) Cartas únicas por mazo (result.uniquePerDeck)
 */
export function ComparisonView({ decks, result, meta }: ComparisonViewProps) {
  const mainDeck = decks[result.mainIndex];

  return (
    <div className="comparison">
      <CardGroup
        title="Común a todos los mazos"
        cards={result.commonToAll}
        meta={meta}
        emptyText="Ninguna carta en común entre todos los mazos."
      />

      <div className="comparison__section">
        <h2 className="comparison__section-title">
          En común con el mazo principal
        </h2>
        {decks.map((deck, i) => {
          if (i === result.mainIndex) return null;
          return (
            <CardGroup
              key={deck.id}
              title={
                <>
                  {mainDeck.name} <span className="cap">∩</span> {deck.name}
                </>
              }
              cards={result.intersectionWithMain[i] ?? []}
              meta={meta}
              emptyText="Sin cartas en común con el mazo principal."
            />
          );
        })}
      </div>

      <div className="comparison__section">
        <h2 className="comparison__section-title">Cartas únicas por mazo</h2>
        <div className="subgroup-list">
          {decks.map((deck, i) => (
            <CardGroup
              key={deck.id}
              variant="subgroup"
              title={
                deck.id === mainDeck.id ? (
                  <>
                    {deck.name} <span className="tag">principal</span>
                  </>
                ) : (
                  deck.name
                )
              }
              cards={result.uniquePerDeck[i] ?? []}
              meta={meta}
              emptyText="Sin cartas exclusivas de este mazo."
            />
          ))}
        </div>
      </div>
    </div>
  );
}
