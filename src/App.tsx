import { useEffect, useMemo, useRef, useState } from "react";
import type { ComparisonResult, Deck, ScryfallCard } from "./types";
import { normalizeName } from "./lib/normalize";
import { compareDecks } from "./lib/compare";
import { fetchCardData } from "./lib/scryfall";
import { DeckAddForm } from "./components/DeckAddForm";
import { DeckStrip } from "./components/DeckStrip";
import { ComparisonView } from "./components/ComparisonView";

export default function App() {
  const [decks, setDecks] = useState<Deck[]>([]);
  const [meta, setMeta] = useState<Map<string, ScryfallCard>>(new Map());
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Tracks which normalized names we've already requested from Scryfall so we
  // only fetch the delta as decks are added.
  const fetchedKeys = useRef<Set<string>>(new Set());

  function addDeck(deck: Deck) {
    setDecks((prev) => [...prev, deck]);
  }

  function removeDeck(id: string) {
    setDecks((prev) => prev.filter((d) => d.id !== id));
  }

  function reorderDecks(from: number, to: number) {
    setDecks((prev) => {
      if (from < 0 || from >= prev.length || to < 0 || to >= prev.length) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  // Reactively fetch Scryfall metadata for any card names we haven't seen yet.
  useEffect(() => {
    const missing = new Set<string>();
    const originalByKey = new Map<string, string>();
    for (const deck of decks) {
      for (const card of deck.cards) {
        const key = normalizeName(card.name);
        if (!fetchedKeys.current.has(key) && !missing.has(key)) {
          missing.add(key);
          originalByKey.set(key, card.name);
        }
      }
    }
    if (missing.size === 0) return;

    let cancelled = false;
    const names = Array.from(originalByKey.values());
    // Optimistically mark as fetched so re-renders don't re-request in-flight.
    for (const key of missing) fetchedKeys.current.add(key);

    setMetaLoading(true);
    setMetaError(null);
    fetchCardData(names)
      .then((fetched) => {
        if (cancelled) return;
        setMeta((prev) => {
          const next = new Map(prev);
          for (const [key, card] of fetched) next.set(key, card);
          return next;
        });
      })
      .catch((err) => {
        if (cancelled) return;
        // Allow a retry on the failed keys.
        for (const key of missing) fetchedKeys.current.delete(key);
        const message =
          err instanceof Error
            ? err.message
            : "No se pudieron cargar las imágenes de las cartas.";
        setMetaError(message);
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [decks]);

  const result: ComparisonResult | null = useMemo(() => {
    if (decks.length < 2) return null;
    return compareDecks(decks, 0);
  }, [decks]);

  return (
    <div className="app">
      <header className="app__header">
        <h1 className="app__title">MTG Deck Compare</h1>
        <p className="app__subtitle">
          Compará mazos contra un mazo principal y descubrí qué cartas comparten.
        </p>
      </header>

      <main className="app__main">
        <DeckAddForm onAdd={addDeck} />

        {decks.length > 0 && (
          <DeckStrip
            decks={decks}
            onReorder={reorderDecks}
            onRemove={removeDeck}
          />
        )}

        {metaError && (
          <p className="banner banner--error" role="alert">
            {metaError}
          </p>
        )}

        {metaLoading && (
          <p className="banner banner--info">
            <span className="spinner" aria-hidden /> Cargando imágenes de
            cartas…
          </p>
        )}

        {decks.length < 2 ? (
          <section className="empty-state">
            <div className="empty-state__card">
              <h2 className="empty-state__title">Empezá agregando mazos</h2>
              <p className="empty-state__text">
                Agregá al menos <strong>dos</strong> mazos —por link de Moxfield
                o pegando la lista— para ver la comparación. El primer mazo del
                orden es el <strong>principal</strong>; arrastralo para
                cambiarlo.
              </p>
            </div>
          </section>
        ) : (
          result && (
            <ComparisonView decks={decks} result={result} meta={meta} />
          )
        )}
      </main>

      <footer className="app__footer">
        Datos de cartas por Scryfall · Mazos por Moxfield
      </footer>
    </div>
  );
}
