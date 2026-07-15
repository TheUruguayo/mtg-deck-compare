import { useState } from "react";

interface CopyButtonProps {
  /** Card names to copy, one per line as "1 {name}" (import-friendly). */
  cards: string[];
  /** Accessible label / tooltip. */
  label?: string;
}

/**
 * Copies a card list to the clipboard as a decklist ("1 Card Name" per line),
 * ready to paste into Moxfield / Archidekt / this app. Shows a brief "Copiado".
 */
export function CopyButton({ cards, label = "Copiar lista" }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const text = cards.map((name) => `1 ${name}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback for browsers/contexts without the async clipboard API.
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* give up silently */
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <button
      type="button"
      className={`copy-btn ${copied ? "copy-btn--done" : ""}`}
      onClick={handleCopy}
      disabled={cards.length === 0}
      aria-label={label}
      title={label}
    >
      {copied ? "✓ Copiado" : "Copiar"}
    </button>
  );
}
