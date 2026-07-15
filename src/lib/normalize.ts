// Shared card-name normalization used by parsers, the Scryfall client, and the
// comparison engine so that the SAME string keys line up everywhere.
// Authored by the integrator as part of the shared contract.

/**
 * Canonical matching key for a card name.
 * - lowercased, trimmed, internal whitespace collapsed
 * - for double-faced / split cards ("Front // Back") we key on the FRONT face,
 *   which is how Moxfield and most lists reference the card.
 * - strips a leading Arena/MTGO collector suffix is NOT done here (that is the
 *   parser's job) — this function only sees a bare name.
 */
export function normalizeName(name: string): string {
  const front = name.split("//")[0];
  return front
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
