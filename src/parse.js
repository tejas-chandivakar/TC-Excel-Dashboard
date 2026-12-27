// Read an uploaded file into a normalised workbook using WebToXL.

import { XlsxReader, parseDelimited } from 'webtoxl';
import { detectColumnType } from './detect.js';

function colLetter(n) {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
}
function colOf(ref) {
  const m = /^([A-Z]+)\d+$/.exec(ref);
  if (!m) return 0;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return c;
}

/** Read a File/Blob → { kind, sheetNames, buildSheet(name, headerRow) }. */
export async function readFile(file) {
  const name = file.name || 'data';
  const ext = name.toLowerCase().split('.').pop();
  const buf = new Uint8Array(await file.arrayBuffer());

  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') {
    const text = new TextDecoder().decode(buf);
    const delim = ext === 'tsv' ? '\t' : guessDelimiter(text);
    const aoa = parseDelimited(text, { delimiter: delim });
    return csvWorkbook(name, aoa);
  }

  let reader;
  try {
    reader = await XlsxReader.load(buf);
  } catch (e) {
    throw new Error(friendlyError(e, ext));
  }
  const sheetNames = reader.sheetNames;
  return {
    fileName: name,
    kind: 'xlsx',
    sheetNames,
    detectHeaderRow: (sheet) => safe(() => reader.detectHeaderRow(sheet), 1),
    buildSheet: (sheet, headerRow) => buildFromReader(reader, sheet, headerRow),
  };
}

function buildFromReader(reader, sheet, headerRow) {
  const raw = reader.readSheet(sheet, { dates: true });
  const hdrRow = headerRow || reader.detectHeaderRow(sheet) || 1;

  // Gather header names by column.
  const hdr = raw.rows.find((r) => r.row === hdrRow);
  const colToName = new Map();
  const seen = new Map();
  if (hdr) {
    for (const c of hdr.cells) {
      const col = colOf(c.ref);
      let nm = c.value != null && c.value !== '' ? String(c.value) : `Column_${colLetter(col)}`;
      const n = seen.get(nm) || 0; seen.set(nm, n + 1);
      if (n > 0) nm = `${nm}_${n + 1}`;
      colToName.set(col, nm);
    }
  }
  const cols = [...colToName.keys()].sort((a, b) => a - b);

  // Build records + per-column value samples and numFmt hints.
  const records = [];
  const samples = new Map(cols.map((c) => [c, []]));
  const numFmts = new Map();
  for (const r of raw.rows) {
    if (r.row <= hdrRow) continue;
    const cellByCol = new Map();
    let allEmpty = true;
    for (const c of r.cells) {
      const col = colOf(c.ref);
      if (!colToName.has(col)) continue;
      cellByCol.set(col, c.value);
      if (c.value != null && c.value !== '') allEmpty = false;
      if (!numFmts.has(col) && c.numFmt && c.numFmt !== 'General') numFmts.set(col, c.numFmt);
      if (samples.get(col) && samples.get(col).length < 200) samples.get(col).push(c.value);
    }
    if (allEmpty) continue;
    const rec = {};
    for (const col of cols) rec[colToName.get(col)] = cellByCol.has(col) ? cellByCol.get(col) : null;
    records.push(rec);
  }

  const columns = cols.map((col) => {
    const key = colToName.get(col);
    const det = detectColumnType(samples.get(col) || [], numFmts.get(col) || '');
    return { key, name: key, originalName: key, ...det, numFmt: numFmts.get(col) || '' };
  });

  return { headerRow: hdrRow, columns, records };
}

function csvWorkbook(name, aoa) {
  return {
    fileName: name,
    kind: 'csv',
    sheetNames: ['CSV'],
    detectHeaderRow: () => 1,
    buildSheet: (_sheet, headerRow) => {
      const hr = (headerRow || 1) - 1;
      const header = (aoa[hr] || []).map((h, i) => (h != null && h !== '' ? String(h) : `Column_${colLetter(i + 1)}`));
      const seen = new Map();
      const names = header.map((nm) => {
        const n = seen.get(nm) || 0; seen.set(nm, n + 1);
        return n > 0 ? `${nm}_${n + 1}` : nm;
      });
      const records = [];
      const samples = names.map(() => []);
      for (let r = hr + 1; r < aoa.length; r++) {
        const row = aoa[r] || [];
        if (row.every((v) => v == null || v === '')) continue;
        const rec = {};
        names.forEach((nm, i) => {
          const v = row[i] ?? null;
          rec[nm] = v;
          if (samples[i].length < 200) samples[i].push(v);
        });
        records.push(rec);
      }
      const columns = names.map((key, i) => {
        const det = detectColumnType(samples[i]);
        return { key, name: key, originalName: key, ...det, numFmt: '' };
      });
      return { headerRow: headerRow || 1, columns, records };
    },
  };
}

function guessDelimiter(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  for (const ch of line) if (ch in counts) counts[ch]++;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

function friendlyError(e, ext) {
  const m = String(e.message || e);
  if (/\.xls.*OLE2|legacy \.xls/i.test(m)) return 'This is an old .xls file. Please save it as .xlsx in Excel or LibreOffice and upload again.';
  if (/encrypted/i.test(m)) return 'This file is password protected. Remove the password and upload again.';
  if (/ZIP|EOCD|central directory/i.test(m)) return `This file (${ext}) could not be read. Please upload a valid .xlsx or .csv file.`;
  return 'Error reading file: ' + m;
}

function safe(fn, fallback) {
  try { return fn(); } catch { return fallback; }
}
