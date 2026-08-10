import { useMemo, useState } from "react";
import type { Deck, ScryfallCard } from "../types";
import { detectArchetype, templateRatios } from "../lib/archetype";
import type { RatioStatus } from "../lib/archetype";
import { stats, colorIdentityViolations, singletonViolations } from "../lib/manacurve";
import { manaBaseHealth } from "../lib/karsten";
import { analyzeCommander } from "../lib/commander";
import type { Color } from "../lib/mana";
import "./healthoverview.css";

interface Props {
  deck: Deck;
  meta: Map<string, ScryfallCard>;
  /** Jump to a tab id ("composition" | "commander" | "hands" | ... ). */
  onNavigate?: (tab: string) => void;
}

/** Human-readable Spanish color names for mana-source messaging. */
const COLOR_NAME: Record<Color, string> = {
  W: "blanco",
  U: "azul",
  B: "negro",
  R: "rojo",
  G: "verde",
};

/** Archetype → Spanish display label. */
const ARCHETYPE_LABEL: Record<string, string> = {
  aggro: "Aggro",
  midrange: "Midrange",
  control: "Control",
  combo: "Combo",
  tokens: "Tokens",
  ramp: "Ramp",
};

/** Map a template/manabase status to an accessible icon + severity class. */
function ratioGlyph(status: RatioStatus): { icon: string; cls: string; word: string } {
  if (status === "ok") return { icon: "✓", cls: "ok", word: "bien" };
  if (status === "low") return { icon: "▾", cls: "warn", word: "bajo" };
  return { icon: "▴", cls: "warn", word: "alto" };
}

/**
 * "One glance" health dashboard for the selected EDH deck. Sits above the
 * analysis tabs and summarizes archetype, Command-Zone template ratios, mana
 * base (Karsten), commander shape and legality — each block deep-links into the
 * relevant tab. Degrades to a loading state while Scryfall metadata streams in.
 */
export function HealthOverview({ deck, meta, onNavigate }: Props) {
  const [open, setOpen] = useState(true);

  const model = useMemo(() => {
    const st = stats(deck, meta);
    const ready = st.lands + st.nonlands > 0;
    if (!ready) {
      return { ready: false as const, st };
    }
    const archetype = detectArchetype(deck, meta);
    const ratios = templateRatios(deck, meta);
    const manaBase = manaBaseHealth(deck, meta);
    const manaDeficits = manaBase.filter((m) => m.status !== "ok");
    const commanders = analyzeCommander(deck, meta);
    const singleton = singletonViolations(deck);
    const colorId = colorIdentityViolations(deck, meta);
    const hasCommander = (deck.commanders?.length ?? 0) > 0;
    return {
      ready: true as const,
      st,
      archetype,
      ratios,
      manaBase,
      manaDeficits,
      commanders,
      singleton,
      colorId,
      hasCommander,
      legalityCount: singleton.length + colorId.length,
    };
  }, [deck, meta]);

  const go = (tab: string) => () => onNavigate?.(tab);

  return (
    <section className="ho" aria-label="Salud del mazo">
      <header className="ho__head">
        <h2 className="ho__title">Salud del mazo</h2>
        <button
          type="button"
          className="ho__toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Ocultar" : "Mostrar"}
          <span className="ho__chevron" aria-hidden>
            {open ? "▲" : "▼"}
          </span>
        </button>
      </header>

      {open &&
        (!model.ready ? (
          <div className="ho__loading" role="status">
            <span className="spinner" aria-hidden /> Calculando salud del mazo…
          </div>
        ) : (
          <div className="ho__grid">
            {/* --- Arquetipo ------------------------------------------------ */}
            <div className="ho-card ho-card--arch">
              <span className="ho-card__label">Arquetipo</span>
              <div className="ho-arch">
                <span className="ho-badge">
                  {ARCHETYPE_LABEL[model.archetype.archetype] ??
                    model.archetype.archetype}
                </span>
                <span className="ho-arch__conf">
                  {Math.round(model.archetype.confidence * 100)}% confianza
                </span>
              </div>
              <p className="ho-arch__reason">
                {model.archetype.reasons[0] ?? "Sin señal dominante"}
              </p>
            </div>

            {/* --- Semáforos de template ----------------------------------- */}
            <button
              type="button"
              className="ho-card ho-card--link"
              onClick={go("composition")}
              title="Ver composición"
            >
              <span className="ho-card__label">
                Template <span className="ho-card__cta">Composición →</span>
              </span>
              <div className="ho-lights">
                {model.ratios.map((r) => {
                  const g = ratioGlyph(r.status);
                  return (
                    <span
                      key={r.key}
                      className={`ho-light ho-light--${g.cls}`}
                      title={`${r.label}: ${r.have} (objetivo ${r.target}) — ${g.word}`}
                    >
                      <span className="ho-light__icon" aria-hidden>
                        {g.icon}
                      </span>
                      <span className="ho-light__name">{r.label}</span>
                      <span className="ho-light__val">
                        {r.have}
                        <small>/{r.target}</small>
                      </span>
                    </span>
                  );
                })}
              </div>
            </button>

            {/* --- Base de maná (Karsten) ---------------------------------- */}
            <button
              type="button"
              className="ho-card ho-card--link"
              onClick={go("composition")}
              title="Ver base de maná"
            >
              <span className="ho-card__label">
                Base de maná <span className="ho-card__cta">Composición →</span>
              </span>
              {model.manaDeficits.length === 0 ? (
                <p className="ho-mana ho-mana--ok">
                  <span aria-hidden>✓</span> Base de maná sana
                </p>
              ) : (
                <ul className="ho-mana__list">
                  {model.manaDeficits.map((m) => (
                    <li
                      key={m.color}
                      className={`ho-mana__item ho-mana__item--${
                        m.status === "veryLow" ? "bad" : "warn"
                      }`}
                    >
                      <span aria-hidden>{m.status === "veryLow" ? "✕" : "▾"}</span>{" "}
                      Faltan {Math.abs(m.delta)} fuente
                      {Math.abs(m.delta) === 1 ? "" : "s"} de {COLOR_NAME[m.color]}
                    </li>
                  ))}
                </ul>
              )}
            </button>

            {/* --- Comandante ---------------------------------------------- */}
            {model.hasCommander && model.commanders[0] && (
              <button
                type="button"
                className="ho-card ho-card--link"
                onClick={go("commander")}
                title="Ver comandante"
              >
                <span className="ho-card__label">
                  Comandante <span className="ho-card__cta">Comandante →</span>
                </span>
                <p className="ho-cmd">
                  <strong>{model.commanders[0].name}</strong>
                  <span className="ho-cmd__cmc">CMC {model.commanders[0].cmc}</span>
                </p>
                <div className="ho-cmd__tags">
                  {model.commanders[0].isManaDoubler && (
                    <span className="ho-tag ho-tag--info">Duplicador de maná</span>
                  )}
                  {model.commanders[0].activated && (
                    <span className="ho-tag">Habilidad activada</span>
                  )}
                  {!model.commanders[0].isManaDoubler &&
                    !model.commanders[0].activated && (
                      <span className="ho-cmd__none">Sin habilidad de maná</span>
                    )}
                </div>
              </button>
            )}

            {/* --- Legalidad ----------------------------------------------- */}
            <div
              className={`ho-card ho-card--legal ho-card--${
                model.legalityCount > 0 ? "bad" : "ok"
              }`}
            >
              <span className="ho-card__label">Legalidad</span>
              {model.legalityCount > 0 ? (
                <p className="ho-legal ho-legal--bad">
                  <span aria-hidden>⚠</span> {model.legalityCount} problema
                  {model.legalityCount === 1 ? "" : "s"}
                  <small className="ho-legal__detail">
                    {model.singleton.length > 0 &&
                      `${model.singleton.length} singleton`}
                    {model.singleton.length > 0 && model.colorId.length > 0 && " · "}
                    {model.colorId.length > 0 &&
                      `${model.colorId.length} identidad de color`}
                  </small>
                </p>
              ) : model.hasCommander ? (
                <p className="ho-legal ho-legal--ok">
                  <span aria-hidden>✓</span> Legal
                </p>
              ) : (
                <p className="ho-legal ho-legal--muted">Sin comandante</p>
              )}
            </div>

            {/* --- CTAs ---------------------------------------------------- */}
            <div className="ho-card ho-card--cta">
              <span className="ho-card__label">Explorar</span>
              <div className="ho-cta__row">
                <button
                  type="button"
                  className="ho-cta__btn"
                  onClick={go("hands")}
                >
                  Ver simulación de manos →
                </button>
                <button
                  type="button"
                  className="ho-cta__btn"
                  onClick={go("probability")}
                >
                  Probabilidades →
                </button>
              </div>
            </div>
          </div>
        ))}
    </section>
  );
}
