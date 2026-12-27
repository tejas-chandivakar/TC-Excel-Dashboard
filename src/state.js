// Central application state + derived data.

import { coerce } from './detect.js';
import { defaultFormat } from './format.js';
import { loadSettings, loadFileConfig } from './settings.js';

export const state = {
  wb: null,
  fileName: '',
  sheetIndex: 0,
  sheetName: '',
  headerRow: null,
  columns: [],       // [{ key, name, originalName, type, numeric, format, hidden, order, numFmt }]
  rawRecords: [],    // original values as read
  records: [],       // values coerced to current column types
  filters: {},       // key -> filter descriptor
  charts: [],
  sort: null,        // { key, dir: 1|-1 }
  search: '',
  page: 0,
  settings: loadSettings(),
};

export function fileConfigKey() {
  return `${state.fileName}::${state.sheetName}`;
}

/** Build a sheet into working state, merging any saved per-file config. */
export function buildSheet(sheetIndex, headerRow) {
  const name = state.wb.sheetNames[sheetIndex];
  const hr = headerRow || state.wb.detectHeaderRow(name) || 1;
  const built = state.wb.buildSheet(name, hr);

  state.sheetIndex = sheetIndex;
  state.sheetName = name;
  state.headerRow = built.headerRow;
  state.rawRecords = built.records;

  // base columns with default formats + order
  let columns = built.columns.map((c, i) => ({
    ...c,
    format: defaultFormat(c.type, state.settings),
    hidden: false,
    order: i,
  }));

  // merge saved config if enabled
  if (state.settings.rememberFormats) {
    const saved = loadFileConfig(`${state.fileName}::${name}`);
    if (saved && saved.columns) {
      const byKey = new Map(saved.columns.map((s) => [s.key, s]));
      columns = columns.map((c) => {
        const s = byKey.get(c.key);
        return s ? { ...c, type: s.type ?? c.type, name: s.name ?? c.name, hidden: s.hidden ?? false, order: s.order ?? c.order, format: s.format ?? c.format, numeric: isNumeric(s.type ?? c.type) } : c;
      });
    }
  }

  state.columns = columns;
  recoerceAll();
  state.filters = {};
  state.sort = null;
  state.search = '';
  state.page = 0;
}

function isNumeric(type) {
  return ['integer', 'number', 'currency', 'percent'].includes(type);
}

/** Re-coerce every record from raw values to current column types. */
export function recoerceAll() {
  state.records = state.rawRecords.map((raw) => {
    const rec = {};
    for (const c of state.columns) rec[c.key] = coerce(raw[c.key], c.type);
    return rec;
  });
}

/** Change one column's type and re-coerce just that column. */
export function setColumnType(key, type) {
  const col = state.columns.find((c) => c.key === key);
  if (!col) return;
  col.type = type;
  col.numeric = isNumeric(type);
  col.format = defaultFormat(type, state.settings);
  for (let i = 0; i < state.records.length; i++) {
    state.records[i][key] = coerce(state.rawRecords[i][key], type);
  }
}

export function visibleColumns() {
  return [...state.columns].filter((c) => !c.hidden).sort((a, b) => a.order - b.order);
}
export function orderedColumns() {
  return [...state.columns].sort((a, b) => a.order - b.order);
}
export function col(key) { return state.columns.find((c) => c.key === key); }

/** Records after filters, search and sort. */
export function derived() {
  let rows = state.records;
  const fEntries = Object.entries(state.filters);
  if (fEntries.length) {
    rows = rows.filter((r) => fEntries.every(([key, f]) => matchFilter(r[key], f)));
  }
  if (state.search.trim()) {
    const q = state.search.trim().toLowerCase();
    const vis = visibleColumns();
    rows = rows.filter((r) => vis.some((c) => String(r[c.key] ?? '').toLowerCase().includes(q)));
  }
  if (state.sort) {
    const { key, dir } = state.sort;
    rows = [...rows].sort((a, b) => cmp(a[key], b[key]) * dir);
  }
  return rows;
}

function matchFilter(v, f) {
  if (f.type === 'category') return f.values.has(v == null || v === '' ? '(blank)' : String(v));
  if (f.type === 'range') {
    const n = typeof v === 'number' ? v : null;
    if (n == null) return false;
    return (f.min == null || n >= f.min) && (f.max == null || n <= f.max);
  }
  if (f.type === 'date') {
    const t = v instanceof Date ? v.getTime() : null;
    if (t == null) return false;
    return (f.from == null || t >= f.from) && (f.to == null || t <= f.to);
  }
  return true;
}

function cmp(a, b) {
  const an = a == null || a === '', bn = b == null || b === '';
  if (an && bn) return 0;
  if (an) return 1;
  if (bn) return -1;
  if (a instanceof Date && b instanceof Date) return a - b;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

export function columnConfigForSave() {
  return {
    headerRow: state.headerRow,
    columns: state.columns.map((c) => ({ key: c.key, name: c.name, type: c.type, hidden: c.hidden, order: c.order, format: c.format })),
    charts: state.charts,
  };
}
