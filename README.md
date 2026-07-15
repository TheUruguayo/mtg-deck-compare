# MTG Deck Compare

Compará N mazos de Magic: The Gathering contra un **mazo principal** y mirá qué cartas
comparten y cuáles son únicas. Los mazos se cargan desde un **link de Moxfield** o pegando
la **lista de cartas**. Las imágenes salen de [Scryfall](https://scryfall.com).

App 100% estática (React + TypeScript + Vite). Sin backend, sin cuentas corporativas.

## Qué muestra

- **Común a todos los mazos** — cartas que están en *todos* los mazos.
- **En común con el principal** — por cada mazo secundario, su intersección con el mazo principal.
- **Cartas únicas por mazo** — cartas que solo tiene ese mazo y ningún otro.
- **Drag & drop** — arrastrá un mazo al primer lugar para convertirlo en el mazo principal; todo se recalcula.

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests del motor de comparación
npm run build    # genera dist/
```

## Deploy

**Vercel:** importá el repo; Vercel autodetecta Vite (build `npm run build`, output `dist`). Sin config extra.

**GitHub Pages:** el workflow en `.github/workflows/deploy.yml` buildea y publica en cada push a `main`.
Activá Pages en *Settings → Pages → Source: GitHub Actions*.

> Nota: Moxfield bloquea el fetch directo desde el navegador (Cloudflare + CORS). La app usa un
> proxy CORS público como best-effort; si falla, pegá la lista del mazo a mano (fallback siempre disponible).
