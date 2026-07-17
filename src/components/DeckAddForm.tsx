import { useState } from "react";
import type { Deck } from "../types";
import { extractMoxfieldId, fetchMoxfieldDeck } from "../lib/moxfield";
import { parseDecklist } from "../lib/decklist";

type Mode = "link" | "paste";

interface DeckAddFormProps {
  /** Called with a freshly built deck to add to the app state. */
  onAdd: (deck: Deck) => void;
}

/**
 * Form to add a deck either by Moxfield URL (with a paste fallback when the
 * fetch fails / the URL is not a Moxfield link) or purely by pasting a list.
 */
export function DeckAddForm({ onAdd }: DeckAddFormProps) {
  const [mode, setMode] = useState<Mode>("link");

  // Shared fields
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [listText, setListText] = useState("");

  // UI state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // When the link flow fails we reveal a paste fallback so the user can still
  // add that specific deck by pasting its list.
  const [showFallback, setShowFallback] = useState(false);

  function resetLinkFlow() {
    setUrl("");
    setName("");
    setListText("");
    setError(null);
    setShowFallback(false);
  }

  function resetPasteFlow() {
    setName("");
    setListText("");
    setError(null);
  }

  async function handleLinkSubmit() {
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Pegá un link de Moxfield o cambiá a “Pegar lista”.");
      return;
    }

    const id = extractMoxfieldId(trimmed);
    if (id === null) {
      setError(
        "Ese link no parece de Moxfield. Podés pegar la lista del mazo abajo.",
      );
      setShowFallback(true);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const deck = await fetchMoxfieldDeck(trimmed);
      onAdd(deck);
      resetLinkFlow();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "No se pudo cargar el mazo desde Moxfield.";
      setError(message);
      setShowFallback(true);
    } finally {
      setLoading(false);
    }
  }

  function handleFallbackSubmit() {
    const text = listText.trim();
    if (!text) {
      setError("Pegá la lista del mazo para poder agregarlo.");
      return;
    }
    try {
      const deck = parseDecklist(text, name.trim() || undefined);
      onAdd(deck);
      resetLinkFlow();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "No se pudo leer la lista pegada.";
      setError(message);
    }
  }

  function handlePasteSubmit() {
    const text = listText.trim();
    if (!text) {
      setError("Pegá la lista del mazo para poder agregarlo.");
      return;
    }
    try {
      const deck = parseDecklist(text, name.trim() || undefined);
      onAdd(deck);
      resetPasteFlow();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "No se pudo leer la lista pegada.";
      setError(message);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setShowFallback(false);
    setListText("");
    setName("");
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);
    let added = 0;
    const failures: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const text = await file.text();
        // Use the filename (without extension) as the deck name.
        const deckName = file.name.replace(/\.[^.]+$/, "").trim() || undefined;
        const deck = parseDecklist(text, deckName);
        if (deck.cards.length === 0) {
          failures.push(file.name);
          continue;
        }
        onAdd(deck);
        added++;
      } catch {
        failures.push(file.name);
      }
    }
    if (added === 0) {
      setError("No pude leer ninguna lista de los archivos elegidos.");
    } else if (failures.length > 0) {
      setError(`Agregué ${added}, pero fallaron: ${failures.join(", ")}.`);
    }
  }

  return (
    <section className="add-form" aria-label="Agregar mazo">
      <div className="add-form__tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "link"}
          className={`tab ${mode === "link" ? "tab--active" : ""}`}
          onClick={() => switchMode("link")}
        >
          Link de Moxfield
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "paste"}
          className={`tab ${mode === "paste" ? "tab--active" : ""}`}
          onClick={() => switchMode("paste")}
        >
          Pegar lista
        </button>
      </div>

      {mode === "link" && (
        <div className="add-form__body">
          <div className="field-row">
            <input
              type="url"
              className="input"
              placeholder="https://www.moxfield.com/decks/…"
              value={url}
              disabled={loading}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !loading) handleLinkSubmit();
              }}
              aria-label="Link de Moxfield"
            />
            <button
              type="button"
              className="btn btn--primary"
              onClick={handleLinkSubmit}
              disabled={loading}
            >
              {loading ? <span className="spinner" aria-hidden /> : null}
              {loading ? "Cargando…" : "Agregar"}
            </button>
          </div>

          {showFallback && (
            <div className="add-form__fallback">
              <label className="field-label" htmlFor="fallback-name">
                Nombre del mazo (opcional)
              </label>
              <input
                id="fallback-name"
                type="text"
                className="input"
                placeholder="p. ej. Mono-Red Aggro"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <label className="field-label" htmlFor="fallback-list">
                Pegá la lista de este mazo
              </label>
              <textarea
                id="fallback-list"
                className="textarea"
                rows={8}
                placeholder={"4 Lightning Bolt\n2 Mountain\n…"}
                value={listText}
                onChange={(e) => setListText(e.target.value)}
              />
              <button
                type="button"
                className="btn btn--primary"
                onClick={handleFallbackSubmit}
              >
                Agregar desde lista
              </button>
            </div>
          )}
        </div>
      )}

      {mode === "paste" && (
        <div className="add-form__body">
          <label className="field-label" htmlFor="paste-name">
            Nombre del mazo (opcional)
          </label>
          <input
            id="paste-name"
            type="text"
            className="input"
            placeholder="p. ej. Azorius Control"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <label className="field-label" htmlFor="paste-list">
            Lista del mazo
          </label>
          <textarea
            id="paste-list"
            className="textarea"
            rows={8}
            placeholder={"4 Lightning Bolt\n2 Mountain\n…"}
            value={listText}
            onChange={(e) => setListText(e.target.value)}
          />
          <button
            type="button"
            className="btn btn--primary"
            onClick={handlePasteSubmit}
          >
            Agregar
          </button>
        </div>
      )}

      <div className="add-form__files">
        <label className="file-drop">
          <input
            type="file"
            accept=".txt,text/plain"
            multiple
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = ""; // allow re-selecting the same file
            }}
          />
          <span>📄 Subir uno o varios .txt</span>
        </label>
      </div>

      {error && (
        <p className="add-form__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
