// A record can move across an offset boundary between requests. Keep its position
// and apply the latest version; the next request still uses the server offset.
export function mergeRowBatch<T extends { id?: unknown }>(previous: readonly T[], batch: readonly T[]): T[] {
  const byId = new Map(previous.map(row => [row.id, row]));
  for (const row of batch) byId.set(row.id, row);
  return [...byId.values()];
}

// Refresh the loaded extent, including its continuation token, in one state update.
export async function readRowWindow<T, Page, Cursor>(
  first: Cursor,
  count: number,
  fetchPage: (cursor: Cursor) => Promise<Page>,
  rowsOf: (page: Page) => readonly T[],
  nextOf: (page: Page, cursor: Cursor) => Cursor | null,
  current: () => boolean,
) {
  let cursor = first;
  const rows: T[] = [];
  for (;;) {
    const page = await fetchPage(cursor);
    const batch = rowsOf(page);
    rows.push(...batch);
    const next = batch.length ? nextOf(page, cursor) : null;
    if (next === null || next === cursor || rows.length >= count || !current()) {
      return { page, rows, next: next === cursor ? null : next };
    }
    cursor = next;
  }
}
