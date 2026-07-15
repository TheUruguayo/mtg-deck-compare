import { useState } from "react";
import type { Deck } from "../types";

interface DeckStripProps {
  decks: Deck[];
  /** Reorder decks by moving the deck at `from` to index `to`. */
  onReorder: (from: number, to: number) => void;
  onRemove: (id: string) => void;
}

/**
 * Horizontal, drag-reorderable strip of decks. Position 0 is the MAIN deck
 * (badged "PRINCIPAL"). Dragging a deck to the front makes it main.
 */
export function DeckStrip({ decks, onReorder, onRemove }: DeckStripProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  function handleDrop(target: number) {
    if (dragIndex !== null && dragIndex !== target) {
      onReorder(dragIndex, target);
    }
    setDragIndex(null);
    setOverIndex(null);
  }

  return (
    <section className="deck-strip" aria-label="Mazos cargados">
      <div className="deck-strip__scroll">
        {decks.map((deck, index) => {
          const isMain = index === 0;
          const isDragging = dragIndex === index;
          const isOver = overIndex === index && dragIndex !== index;
          return (
            <article
              key={deck.id}
              className={[
                "deck-card",
                isMain ? "deck-card--main" : "",
                isDragging ? "deck-card--dragging" : "",
                isOver ? "deck-card--over" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              draggable
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
                // Firefox requires data to be set for dnd to fire.
                e.dataTransfer.setData("text/plain", deck.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overIndex !== index) setOverIndex(index);
              }}
              onDragLeave={() => {
                if (overIndex === index) setOverIndex(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                handleDrop(index);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
            >
              <div className="deck-card__header">
                <span className="deck-card__grip" aria-hidden>
                  ⠿
                </span>
                {isMain && <span className="badge badge--main">PRINCIPAL</span>}
                <button
                  type="button"
                  className="deck-card__remove"
                  aria-label={`Quitar ${deck.name}`}
                  title="Quitar mazo"
                  onClick={() => onRemove(deck.id)}
                >
                  ×
                </button>
              </div>
              <h3 className="deck-card__name" title={deck.name}>
                {deck.name}
              </h3>
              <div className="deck-card__meta">
                <span
                  className={`chip chip--${deck.source}`}
                  title={
                    deck.source === "moxfield" ? "Desde Moxfield" : "Lista pegada"
                  }
                >
                  {deck.source === "moxfield" ? "Moxfield" : "Manual"}
                </span>
                <span className="deck-card__count">
                  {deck.cards.length}{" "}
                  {deck.cards.length === 1 ? "carta" : "cartas"}
                </span>
              </div>
            </article>
          );
        })}
      </div>
      <p className="deck-strip__hint">
        Arrastrá un mazo al frente para volverlo el mazo principal.
      </p>
    </section>
  );
}
