// CSV parser and in-memory store. One session holds one uploaded CSV at a time.
// The store is keyed by session id so multiple visitors don't share data.

export interface CsvStore {
  filename: string;
  headers: string[];
  rows: Record<string, string>[];
}

const store = new Map<string, CsvStore>();

export function saveCsv(sessionId: string, filename: string, raw: string): { rows: number; headers: string[] } {
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error('The CSV must have a header row and at least one data row.');
  }
  const headers = parseLine(lines[0]);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = values[idx] ?? '';
    });
    rows.push(row);
  }
  store.set(sessionId, { filename, headers, rows });
  return { rows: rows.length, headers };
}

export function getStore(sessionId: string): CsvStore | undefined {
  return store.get(sessionId);
}

// Split a CSV line, respecting quoted fields that may contain commas.
function parseLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}
