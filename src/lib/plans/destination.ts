// The goal's destination (goals.destination): the user's own words, one per goal, never invented.
// Pure: unit-tested under Node.

/** The database's limit (18_destination_and_day_start.sql). */
export const DESTINATION_MAX = 300;
/** Fewer characters than this is not an answer yet. */
export const DESTINATION_MIN = 3;

/** The text as it will be stored, or null when it isn't an answer yet. Whitespace is tidied, nothing else. */
export function cleanDestination(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length < DESTINATION_MIN) return null;
  return t.slice(0, DESTINATION_MAX);
}
