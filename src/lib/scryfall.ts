// Scryfall client: enriches card names with display metadata.
// Results are keyed by normalizeName(name) so callers can look up by the same
// canonical key the parsers and comparison engine use.

import type { ScryfallCard } from "../types";
import { normalizeName } from "./normalize";

const COLLECTION_URL = "https://api.scryfall.com/cards/collection";
const BATCH_SIZE = 75; // Scryfall's per-request identifier limit.
const REQUEST_DELAY_MS = 90; // polite delay between requests.
// Bumped to scry2 when the cached ScryfallCard shape grew (cmc, oracle, etc.).
const CACHE_PREFIX = "scry2:";

// In-memory cache shared across calls for the lifetime of the page.
const memoryCache = new Map<string, ScryfallCard>();

/** Minimal shape of the Scryfall card fields we consume. */
interface RawScryfallCard {
  name?: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  keywords?: string[];
  produced_mana?: string[];
  colors?: string[];
  color_identity?: string[];
  rarity?: string;
  layout?: string;
  prices?: { usd?: string | null; usd_foil?: string | null };
  scryfall_uri?: string;
  image_uris?: { normal?: string };
  card_faces?: Array<{
    mana_cost?: string;
    oracle_text?: string;
    colors?: string[];
    image_uris?: { normal?: string };
  }>;
}

interface CollectionResponse {
  data?: RawScryfallCard[];
}

/** Pause helper to respect Scryfall's rate-limit guidance. */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Read a cached card from localStorage, if present and parseable. */
function readLocalCache(key: string): ScryfallCard | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return undefined;
    return JSON.parse(raw) as ScryfallCard;
  } catch {
    return undefined;
  }
}

/** Persist a card to localStorage (best-effort; ignores quota errors). */
function writeLocalCache(key: string, card: ScryfallCard): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(card));
  } catch {
    // Storage full or unavailable — the in-memory cache still covers this run.
  }
}

/** Map a raw Scryfall payload to our display + analysis ScryfallCard. */
function toScryfallCard(raw: RawScryfallCard): ScryfallCard {
  const face = raw.card_faces?.[0];
  // Oracle text: prefer top-level, else join faces (DFCs, splits, etc.).
  const oracleText =
    raw.oracle_text ??
    (raw.card_faces
      ? raw.card_faces
          .map((f) => f.oracle_text)
          .filter(Boolean)
          .join("\n//\n")
      : undefined);
  const usd = raw.prices?.usd ?? raw.prices?.usd_foil ?? null;
  return {
    name: raw.name ?? "",
    imageUrl: raw.image_uris?.normal ?? face?.image_uris?.normal,
    manaCost: raw.mana_cost ?? face?.mana_cost,
    cmc: typeof raw.cmc === "number" ? raw.cmc : undefined,
    typeLine: raw.type_line,
    oracleText,
    keywords: raw.keywords,
    producedMana: raw.produced_mana,
    colors: raw.colors ?? face?.colors,
    colorIdentity: raw.color_identity,
    priceUsd: usd != null ? Number(usd) : undefined,
    rarity: raw.rarity,
    layout: raw.layout,
    scryfallUri: raw.scryfall_uri,
  };
}

/** Split an array into chunks of at most `size`. */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Fetch Scryfall metadata for the given card names.
 * @returns a Map keyed by normalizeName(name). Missing cards are simply absent.
 */
export async function fetchCardData(
  names: string[]
): Promise<Map<string, ScryfallCard>> {
  const result = new Map<string, ScryfallCard>();

  // Deduplicate by normalized key, remembering one display name per key to
  // send to Scryfall (Scryfall's fuzzy name resolution is case-insensitive).
  const wanted = new Map<string, string>(); // key -> a display name
  for (const name of names) {
    const key = normalizeName(name);
    if (key === "") continue;
    if (!wanted.has(key)) wanted.set(key, name);
  }

  // Resolve from caches first; collect the ones we still need to fetch.
  const toFetch: Array<{ key: string; name: string }> = [];
  for (const [key, name] of wanted) {
    const cached = memoryCache.get(key) ?? readLocalCache(key);
    if (cached) {
      memoryCache.set(key, cached); // hydrate memory from localStorage
      result.set(key, cached);
    } else {
      toFetch.push({ key, name });
    }
  }

  if (toFetch.length === 0) return result;

  const batches = chunk(toFetch, BATCH_SIZE);

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];

    // Be polite between requests (skip delay before the very first).
    if (b > 0) await delay(REQUEST_DELAY_MS);

    try {
      const res = await fetch(COLLECTION_URL, {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          identifiers: batch.map((item) => ({ name: item.name })),
        }),
      });

      if (!res.ok) {
        console.warn(
          `Scryfall batch failed with status ${res.status}; skipping ${batch.length} cards.`
        );
        continue; // don't let one bad batch kill the rest
      }

      const json = (await res.json()) as CollectionResponse;
      const cards = json.data ?? [];

      for (const raw of cards) {
        const card = toScryfallCard(raw);
        // Key by the normalized returned name so lookups line up exactly.
        const key = normalizeName(card.name);
        if (key === "") continue;
        memoryCache.set(key, card);
        writeLocalCache(key, card);
        result.set(key, card);
      }
      // Cards not returned by Scryfall (not_found) are simply omitted.
    } catch (err) {
      // Network / parse error: warn and continue with the remaining batches.
      console.warn("Scryfall batch request errored; continuing.", err);
    }
  }

  return result;
}
