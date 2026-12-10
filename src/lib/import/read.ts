/**
 * Turns picked files into an ImportData: a zip is opened in memory (only its CSV and JSON entries are
 * read), loose CSV or JSON files are read as they are. Then the right parser is chosen from the content.
 */
import { strFromU8, unzipSync } from 'fflate';

import { isTraktExport, parseTrakt } from './trakt';
import { isTvTimeExport, parseTvTime } from './tvtime';
import type { ExportFile, ImportData } from './types';

/** A picked file: its name and a way to read its bytes. */
export type PickedFile = { name: string; bytes: () => Promise<Uint8Array> };

const WANTED = /\.(csv|json)$/i;

export async function readExportFiles(picked: PickedFile[]): Promise<ExportFile[]> {
  const out: ExportFile[] = [];
  for (const p of picked) {
    const bytes = await p.bytes();
    const isZip = /\.zip$/i.test(p.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04);
    if (isZip) {
      const entries = unzipSync(bytes, { filter: (f) => WANTED.test(f.name) && !f.name.startsWith('__MACOSX/') });
      for (const [name, data] of Object.entries(entries)) out.push({ name, text: strFromU8(data) });
    } else if (WANTED.test(p.name)) {
      out.push({ name: p.name, text: strFromU8(bytes) });
    }
  }
  return out;
}

export function parseExport(files: ExportFile[]): ImportData {
  if (files.length === 0) throw new Error('No CSV or JSON files found. Pick the zip TV Time or Trakt sent you, or the files inside it.');
  if (isTvTimeExport(files)) return parseTvTime(files);
  if (isTraktExport(files)) return parseTrakt(files);
  throw new Error('These files do not look like a TV Time or Trakt export.');
}
