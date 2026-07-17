// Moxfield client: turns a Moxfield deck URL into a Deck.
// Moxfield's API is behind Cloudflare and does not send CORS headers, so all
// requests go through a public CORS proxy (with a couple of fallbacks).

import type { Deck, DeckCard } from "../types";

// Matches /decks/<id> in a moxfield.com URL. The id is alphanumeric with -/_.
const MOXFIELD_DECK_RE =
  /^https?:\/\/(?:www\.)?moxfield\.com\/decks\/([A-Za-z0-9_-]+)/i;

/**
 * Extract the Moxfield deck id from a URL.
 * @returns the id, or null if the URL is not a Moxfield decks URL.
 */
export function extractMoxfieldId(url: string): string | null {
  const m = MOXFIELD_DECK_RE.exec(url.trim());
  return m ? m[1] : null;
}

// Moxfield API endpoints to try, in order (v3 first, then v2 fallback).
function apiUrls(id: string): string[] {
  return [
    `https://api2.moxfield.com/v3/decks/all/${id}`,
    `https://api.moxfield.com/v2/decks/all/${id}`,
  ];
}

// CORS proxies to wrap an API URL with, in order. First success wins.
// `wrapped` proxies return `{ contents: "<json string>" }` instead of raw JSON.
interface Proxy {
  url: (apiUrl: string) => string;
  wrapped?: boolean;
}

const PROXIES: Proxy[] = [
  { url: (u) => `https://api.codetabs.com/v1/proxy/?quest=${encodeURIComponent(u)}` },
  { url: (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}` },
  { url: (u) => `https://thingproxy.freeboard.io/fetch/${u}` },
  { url: (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
  {
    url: (u) => `https://api.allorigins.win/get?url=${encodeURIComponent(u)}`,
    wrapped: true,
  },
];

// --- Raw Moxfield response shapes (only the fields we read) -----------------

interface MoxCardEntry {
  quantity?: number;
  card?: { name?: string };
}

/** v3: boards.<board>.cards is an object map of MoxCardEntry. */
interface MoxV3Response {
  name?: string;
  boards?: {
    mainboard?: { cards?: Record<string, MoxCardEntry> };
    commanders?: { cards?: Record<string, MoxCardEntry> };
  };
}

/** v2: mainboard/commanders are object maps of MoxCardEntry. */
interface MoxV2Response {
  name?: string;
  mainboard?: Record<string, MoxCardEntry>;
  commanders?: Record<string, MoxCardEntry>;
}

type MoxResponse = MoxV3Response & MoxV2Response;

const FRIENDLY_ERROR =
  "No se pudo traer el mazo de Moxfield. Pegá la lista a mano.";

/** Convert a map of MoxCardEntry into DeckCard[], skipping malformed rows. */
function entriesToCards(entries: Record<string, MoxCardEntry>): DeckCard[] {
  const cards: DeckCard[] = [];
  for (const entry of Object.values(entries)) {
    const name = entry?.card?.name?.trim();
    if (!name) continue;
    const count =
      typeof entry.quantity === "number" && entry.quantity > 0
        ? entry.quantity
        : 1;
    cards.push({ name, count });
  }
  return cards;
}

/** Pull mainboard cards from either the v3 or v2 response shape. */
function extractMainboard(data: MoxResponse): DeckCard[] {
  // v3 shape.
  const v3 = data.boards?.mainboard?.cards;
  if (v3 && typeof v3 === "object") {
    return entriesToCards(v3);
  }
  // v2 shape.
  if (data.mainboard && typeof data.mainboard === "object") {
    return entriesToCards(data.mainboard);
  }
  return [];
}

/** Pull commander(s) from either the v3 or v2 response shape. */
function extractCommanders(data: MoxResponse): DeckCard[] {
  const v3 = data.boards?.commanders?.cards;
  if (v3 && typeof v3 === "object") return entriesToCards(v3);
  if (data.commanders && typeof data.commanders === "object") {
    return entriesToCards(data.commanders);
  }
  return [];
}

/**
 * Try every (proxy x apiUrl) combination until one returns valid JSON.
 * @returns the parsed Moxfield response, or null if all attempts fail.
 */
async function fetchViaProxies(id: string): Promise<MoxResponse | null> {
  for (const apiUrl of apiUrls(id)) {
    for (const proxy of PROXIES) {
      try {
        const res = await fetch(proxy.url(apiUrl), {
          headers: { Accept: "application/json" },
        });
        if (!res.ok) continue;
        let json: unknown;
        if (proxy.wrapped) {
          // allorigins /get returns { contents: "<stringified json>" }.
          const outer = (await res.json()) as { contents?: string };
          json = outer.contents ? JSON.parse(outer.contents) : null;
        } else {
          json = await res.json();
        }
        // Guard against proxies that echo an HTML error page as text.
        if (json && typeof json === "object") return json as MoxResponse;
      } catch {
        // Try the next proxy / endpoint.
      }
    }
  }
  return null;
}

/**
 * Fetch a Moxfield deck and build a Deck (mainboard only, source "moxfield").
 * @throws Error with a short Spanish message if the deck can't be retrieved,
 *   so the UI can fall back to manual paste.
 */
export async function fetchMoxfieldDeck(url: string): Promise<Deck> {
  const id = extractMoxfieldId(url);
  if (!id) throw new Error(FRIENDLY_ERROR);

  const data = await fetchViaProxies(id);
  if (!data) throw new Error(FRIENDLY_ERROR);

  const cards = extractMainboard(data);
  if (cards.length === 0) throw new Error(FRIENDLY_ERROR);

  return {
    id,
    name: data.name?.trim() || "Mazo de Moxfield",
    source: "moxfield",
    url,
    cards,
    commanders: extractCommanders(data),
  };
}
