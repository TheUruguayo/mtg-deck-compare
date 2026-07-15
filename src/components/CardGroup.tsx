import type { ReactNode } from "react";
import type { ScryfallCard } from "../types";
import { CardTile } from "./CardTile";
import { CopyButton } from "./CopyButton";

export type GroupAccent = "gold" | "info" | "unique";

interface CardGroupProps {
  title: ReactNode;
  cards: string[];
  meta: Map<string, ScryfallCard>;
  /** Text shown when the group has no cards. */
  emptyText: string;
  /** Render as a lighter sub-group (used inside "unique per deck"). */
  variant?: "panel" | "subgroup";
  /** Color accent for the header rule and the progress bar. */
  accent?: GroupAccent;
  /** Big stat number shown on the right (defaults to cards.length). */
  count?: number;
  /** Small label under the stat number, e.g. "16% del principal". */
  statLabel?: ReactNode;
  /** 0–100 overlap percentage; renders a progress bar when provided. */
  pct?: number;
}

/**
 * A titled panel with a stat (count + optional %), an optional overlap bar, and
 * a responsive grid of card tiles. Shows an empty-state message when empty.
 */
export function CardGroup({
  title,
  cards,
  meta,
  emptyText,
  variant = "panel",
  accent = "gold",
  count,
  statLabel,
  pct,
}: CardGroupProps) {
  const n = count ?? cards.length;
  return (
    <section
      className={`group group--${accent} ${
        variant === "subgroup" ? "group--sub" : ""
      }`}
    >
      <header className="group__header">
        <h3 className="group__title">{title}</h3>
        <div className="group__actions">
          {cards.length > 0 && (
            <CopyButton cards={cards} label={`Copiar ${cards.length} cartas`} />
          )}
          <div className="group__stat">
            <span className="group__count">{n}</span>
            {statLabel != null && (
              <span className="group__stat-label">{statLabel}</span>
            )}
          </div>
        </div>
      </header>

      {pct != null && (
        <div
          className="overlap"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="overlap__bar"
            style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
          />
        </div>
      )}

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
