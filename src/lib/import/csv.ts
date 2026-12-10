/** A small RFC 4180 CSV reader: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF or LF, BOM. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;

  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const [header, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  if (!header) return [];
  const names = header.map((h) => h.trim());
  return body.map((r) => {
    const out: Record<string, string> = {};
    names.forEach((n, j) => (out[n] = r[j] ?? ''));
    return out;
  });
}

/** The first non-empty value among the given columns: exports name the same field differently. */
export function pick(row: Record<string, string>, ...columns: string[]) {
  for (const c of columns) {
    const v = row[c];
    if (v !== undefined && v.trim() !== '') return v.trim();
  }
  return undefined;
}
