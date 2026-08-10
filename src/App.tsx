import { useEffect, useMemo, useRef, useState } from "react";
import type { ComparisonResult, Deck, ScryfallCard } from "./types";
import { normalizeName } from "./lib/normalize";
import { compareDecks } from "./lib/compare";
import { fetchCardData } from "./lib/scryfall";
import { loadDecks, saveDecks } from "./lib/persistence";
import { DeckAddForm } from "./components/DeckAddForm";
import { DeckStrip } from "./components/DeckStrip";
import { ComparisonView } from "./components/ComparisonView";
import { CompositionTab } from "./components/tabs/CompositionTab";
import { HandsTab } from "./components/tabs/HandsTab";
import { ProbabilityTab } from "./components/tabs/ProbabilityTab";
import { ReportTab } from "./components/tabs/ReportTab";
import { CommanderTab } from "./components/tabs/CommanderTab";
import { HealthOverview } from "./components/HealthOverview";
import { EXAMPLE_DECKLIST } from "./lib/exampleDeck";
import { parseDecklist } from "./lib/decklist";

type TabId =
  | "compare"
  | "composition"
  | "commander"
  | "hands"
  | "probability"
  | "report";

interface TabDef {
  id: TabId;
  label: string;
  /** Minimum decks needed for this tab to be usable. */
  minDecks: number;
  /** True if this tab analyzes a single selected deck. */
  single: boolean;
}

const TABS: TabDef[] = [
  { id: "compare", label: "Comparar", minDecks: 2, single: false },
  { id: "composition", label: "Composición", minDecks: 1, single: true },
  { id: "commander", label: "Comandante", minDecks: 1, single: true },
  { id: "hands", label: "Manos", minDecks: 1, single: true },
  { id: "probability", label: "Probabilidades", minDecks: 1, single: true },
  { id: "report", label: "Reporte", minDecks: 1, single: true },
];

export default function App() {
  const [decks, setDecks] = useState<Deck[]>(() => loadDecks());
  const [meta, setMeta] = useState<Map<string, ScryfallCard>>(new Map());
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("composition");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const fetchedKeys = useRef<Set<string>>(new Set());

  // Persist decks whenever they change.
  useEffect(() => {
    saveDecks(decks);
  }, [decks]);

  // Keep the selected (analysis) deck valid; default to the main deck (0).
  useEffect(() => {
    if (decks.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (!selectedId || !decks.some((d) => d.id === selectedId)) {
      setSelectedId(decks[0].id);
    }
  }, [decks, selectedId]);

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

  // Reactively fetch Scryfall metadata for any card names (mainboard +
  // commanders) we haven't requested yet.
  useEffect(() => {
    const missing = new Set<string>();
    const originalByKey = new Map<string, string>();
    for (const deck of decks) {
      const all = [...deck.cards, ...(deck.commanders ?? [])];
      for (const card of all) {
        const key = normalizeName(card.name);
        if (key === "" || fetchedKeys.current.has(key) || missing.has(key)) {
          continue;
        }
        missing.add(key);
        originalByKey.set(key, card.name);
      }
    }
    if (missing.size === 0) return;

    let cancelled = false;
    const names = Array.from(originalByKey.values());
    const requested = names.length;
    for (const key of missing) fetchedKeys.current.add(key);

    // Merge a (partial) result map into meta.
    const mergeMeta = (fetched: Map<string, ScryfallCard>) => {
      setMeta((prev) => {
        const next = new Map(prev);
        for (const [key, card] of fetched) next.set(key, card);
        return next;
      });
    };

    setMetaLoading(true);
    setMetaError(null);
    // Stream partial results as batches land so the UI never looks frozen.
    fetchCardData(names, {
      onProgress: (partial) => {
        if (!cancelled) mergeMeta(partial);
      },
    })
      .then((fetched) => {
        if (cancelled) return;
        mergeMeta(fetched);
        // Report any names Scryfall could not identify (likely typos / odd
        // formatting in the pasted list) so a wrong land/card count is
        // explained instead of silently off.
        let resolved = 0;
        for (const key of missing) if (fetched.has(key)) resolved++;
        const notFound = requested - resolved;
        setMetaError(
          notFound > 0
            ? `No se pudieron identificar ${notFound} de ${requested} cartas (revisá que los nombres estén bien escritos). El resto del análisis usa las que sí cargaron.`
            : null,
        );
      })
      .catch((err) => {
        if (cancelled) return;
        for (const key of missing) fetchedKeys.current.delete(key);
        setMetaError(
          err instanceof Error
            ? err.message
            : "No se pudieron cargar los datos de las cartas.",
        );
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false);
      });

    return () => {
      cancelled = true;
      // If this run is cancelled before it resolved (e.g. React StrictMode's
      // double-invoke on mount, or a fast decks change), roll back the keys we
      // optimistically marked so the next run actually re-fetches them.
      for (const key of missing) fetchedKeys.current.delete(key);
    };
  }, [decks]);

  function loadExample() {
    const deck = parseDecklist(EXAMPLE_DECKLIST, "Kinnan (ejemplo)");
    addDeck(deck);
  }

  // Move a deck to the front (index 0) — it becomes the "principal" for compare.
  function makeMain(id: string) {
    setDecks((prev) => {
      const from = prev.findIndex((d) => d.id === id);
      if (from <= 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.unshift(moved);
      return next;
    });
  }

  const comparison: ComparisonResult | null = useMemo(() => {
    if (decks.length < 2) return null;
    return compareDecks(decks, 0);
  }, [decks]);

  const selectedDeck = decks.find((d) => d.id === selectedId) ?? decks[0] ?? null;
  const activeDef = TABS.find((t) => t.id === activeTab)!;
  const tabUsable = decks.length >= activeDef.minDecks;

  return (
    <div className="app">
      <header className="app__header">
        <h1 className="app__title">MTG Deck Lab</h1>
        <p className="app__subtitle">
          Compará, analizá la curva, simulá manos y calculá probabilidades de tus
          mazos de Magic.
        </p>
      </header>

      <main className="app__main">
        <DeckAddForm onAdd={addDeck} />

        {decks.length > 0 && (
          <DeckStrip
            decks={decks}
            selectedId={selectedDeck?.id ?? null}
            onSelect={setSelectedId}
            onReorder={reorderDecks}
            onMakeMain={makeMain}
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
            <span className="spinner" aria-hidden /> Cargando datos de cartas…
          </p>
        )}

        {decks.length === 0 ? (
          <section className="empty-state">
            <div className="empty-state__card">
              <h2 className="empty-state__title">Empezá agregando mazos</h2>
              <p className="empty-state__text">
                Agregá un mazo por link de Moxfield, pegando la lista o subiendo
                un <strong>.txt</strong>. Con un mazo ya podés ver curva, simular
                manos y calcular probabilidades; con <strong>dos o más</strong>,
                compararlos.
              </p>
              <button
                type="button"
                className="btn btn--primary empty-state__example"
                onClick={loadExample}
              >
                Cargar mazo de ejemplo (Kinnan)
              </button>
            </div>
          </section>
        ) : (
          <>
            <nav className="tabbar" role="tablist" aria-label="Vistas">
              {TABS.map((t) => {
                const usable = decks.length >= t.minDecks;
                return (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={activeTab === t.id}
                    className={`tabbar__tab ${
                      activeTab === t.id ? "tabbar__tab--active" : ""
                    }`}
                    disabled={!usable}
                    title={
                      usable
                        ? undefined
                        : `Necesitás al menos ${t.minDecks} mazos`
                    }
                    onClick={() => setActiveTab(t.id)}
                  >
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {activeDef.single && selectedDeck && (
              <p className="analyzing">
                Analizando: <strong>{selectedDeck.name}</strong>
                {selectedDeck.commanders && selectedDeck.commanders.length > 0 && (
                  <span className="analyzing__cmdr">
                    {" "}
                    · Comandante: {selectedDeck.commanders.map((c) => c.name).join(", ")}
                  </span>
                )}
              </p>
            )}

            {activeDef.single && selectedDeck && (
              <HealthOverview
                deck={selectedDeck}
                meta={meta}
                onNavigate={(tab) => setActiveTab(tab as TabId)}
              />
            )}

            {!tabUsable ? (
              <p className="banner banner--info">
                Esta vista necesita al menos {activeDef.minDecks} mazos.
              </p>
            ) : activeTab === "compare" ? (
              comparison && (
                <ComparisonView decks={decks} result={comparison} meta={meta} />
              )
            ) : activeTab === "composition" ? (
              selectedDeck && <CompositionTab deck={selectedDeck} meta={meta} />
            ) : activeTab === "commander" ? (
              selectedDeck && <CommanderTab deck={selectedDeck} meta={meta} />
            ) : activeTab === "hands" ? (
              selectedDeck && <HandsTab deck={selectedDeck} meta={meta} />
            ) : activeTab === "probability" ? (
              selectedDeck && <ProbabilityTab deck={selectedDeck} meta={meta} />
            ) : (
              selectedDeck && <ReportTab deck={selectedDeck} meta={meta} />
            )}
          </>
        )}
      </main>

      <footer className="app__footer">
        Datos de cartas por Scryfall · Mazos por Moxfield · Análisis 100% local
      </footer>
    </div>
  );
}
