import { useState, type ReactNode } from "react";

interface InfoPanelProps {
  /** Short label on the toggle, e.g. "¿Cómo leer esto?". */
  title?: string;
  /** Explanation content (plain language, first-timer friendly). */
  children: ReactNode;
  /** Open on first render (default collapsed). */
  defaultOpen?: boolean;
}

/**
 * Collapsible help block used at the top of each tab/section. Pairs with a
 * short always-visible intro line (`.tab-intro`) written by the caller.
 */
export function InfoPanel({
  title = "¿Cómo leer esto?",
  children,
  defaultOpen = false,
}: InfoPanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`infopanel ${open ? "infopanel--open" : ""}`}>
      <button
        type="button"
        className="infopanel__toggle"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="infopanel__icon" aria-hidden>
          ⓘ
        </span>
        {title}
        <span className="infopanel__chevron" aria-hidden>
          {open ? "▾" : "▸"}
        </span>
      </button>
      {open && <div className="infopanel__body">{children}</div>}
    </div>
  );
}
