import type { ReactNode } from "react";
import type { ScryfallCard } from "../types";
import { CardTile } from "./CardTile";

interface CardGroupProps {
  title: ReactNode;
  cards: string[];
  meta: Map<string, ScryfallCard>;
  /** Text shown when the group has no cards. */
  emptyText: string;
  /** Render as a lighter sub-group (used inside "unique per deck"). */
  variant?: "panel" | "subgroup";
}

/**
 * A titled panel with a count badge and a responsive grid of card tiles.
 * Renders an empty-state message when there are no cards.
 */
export function CardGroup({
  title,
  cards,
  meta,
  emptyText,
  variant = "panel",
}: CardGroupProps) {
  return (
    <section className={variant === "panel" ? "group" : "subgroup"}>
      <header className="group__header">
        <h3 className="group__title">{title}</h3>
        <span className="group__count">{cards.length}</span>
      </header>
      {cards.length === 0 ? (
        <p className="group__empty">{emptyText}</p>
      ) : (
        <div className="card-grid">
          {cards.map((name) => (
            <CardTile key={name} name={name} meta={meta} />
          ))}
        </div>
      )}
    </section>
  );
}
