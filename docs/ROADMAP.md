# MTG Deck Lab — Audit & Roadmap (constructor pro EDH)

Consolidado de 3 auditorías read-only (consistencia/probabilidad · composición/arquetipo · UX),
2026-08. La app vive fuera del ecosistema MeLi, es estática (React+Vite), Commander/EDH,
100% client-side sobre datos de Scryfall.

## Ya cubierto (sólido)
- Barajado + manos de apertura + keepable %, distribución de tierras, tierras por turno.
- Hipergeométrica exacta: carta clave/outs, combo (inclusión-exclusión), land drop, por turno (play/draw).
- P(color del comandante) por turno; what-if de tierras (cambiar N no-tierras por básicas).
- Curva de maná, tipos, pips vs fuentes, tags (ramp/draw/tutor/removal/boardwipe/counter/recursion/protection), precio, validación singleton + color identity.
- Reporte: veredictos heurísticos + export de prompt para IA.
- Patrón de ayuda: intro + InfoPanel + readout dinámico. Persistencia localStorage. Import .txt.

## Bugs de calidad detectados
1. `colorSources` (prob de color por turno) ignora rocas/dorks → subestima y se contradice con `pipBalance` (Composición). [S]
2. Tag `ramp` demasiado amplio: mezcla dork/roca/land-ramp/ritual/wincon. No mide velocidad real. [M]
3. `protection`/`removal` con falsos positivos (vainilla con ward → "protección"; burn a la cara → "remoción"). [S]
4. `probCardInOpening` usa Monte-Carlo donde hay fórmula hipergeométrica exacta. [S]
5. `expectedLandsByTurn` cuenta tierras robadas acumuladas, no jugadas (cap 1/turno) → no es maná disponible. [S]

## Roadmap (todo suma, no reemplaza)

### A · Comandante (pedido central, hoy 0%)
- Turns-to-cast del comandante: P(maná ≥ CMC ∧ pips correctos) por turno.
- Modelar habilidad: duplicador tipo Kinnan (+X maná al tapear no-tierra) reflejado en el modelo de maná; habilidad activada paga (parsear `{cost}:`) → costo y desde qué turno es viable.
- Panel "Tu comandante".

### B · Overview de salud + arquetipo
- Dashboard de semáforos arriba de todo (curva/tierras/ramp/robo/interacción/colores/legalidad) estilo Command Zone/Karsten.
- Detección de arquetipo (aggro/midrange/control/combo/tokens) para contextualizar umbrales.
- Rollup de interacción (removal+boardwipe+counter) vs template (~10 ramp, ~10 draw, ~10-12 interacción, ~38 tierras).

### C · Maná pro
- Castability por turno: ¿puedo pagar mi curva? (maná disponible contando ramp).
- Maná esperado por turno (no solo tierras).
- Fuentes por color estilo Frank Karsten (sources-needed) → "te faltan N fuentes de azul".
- P(ramp en T1/T2) + categorización de ramp (dork/roca/land/ritual).
- Fix `colorSources` (incluir rocas/dorks). Barrido de #tierras óptimo (33→42).

### D · Mulligan + fixes de tags
- Mulligan analytics real (London): P(mano jugable tras 1/2/3 mulligans).
- Fix falsos positivos de `protection`/`removal`. Picker de mano con hipergeométrica exacta.

### UX (transversal)
- Overview de salud arriba de todo (hoy escondido en Reporte).
- Mazo de ejemplo precargado / onboarding. Default preseleccionado en Probabilidades (el comandante).
- Botón "hacer principal" (el drag no anda en mobile). Skeletons de carga. Foco de teclado visible (a11y).
- Consolidar "¿me tranca el maná?" en un lugar (Manos está sobrecargada, se solapa con Probabilidades).

## Notas
- Todo es cálculo client-side sobre campos que Scryfall ya trae (`oracle_text`, `type_line`, `produced_mana`, `cmc`, `mana_cost`, `keywords`).
- Único caso que necesita input del usuario: efecto exacto de la habilidad del comandante (se puede con preset + heurística sobre el oracle).
- El link de Moxfield depende de proxies CORS públicos (hoy caídos/pagos); alternativa robusta = función serverless. Pegar/`.txt` siempre funciona.
