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
  columns: [],
  rawRecords: [],
  records: [],
  filters: {},
  crossFilter: null,  // { key, value } — set by chart clicks
  charts: [],
  chartOrder: [],     // chart id order for drag-reorder
  hiddenCharts: [],   // chart ids that are hidden
  customKpis: [],     // [{ id, label, col, agg, type, fmtCol }]
  sort: null,
  search: '',
  page: 0,
  settings: loadSettings(),
  conditionalFmtRules: {}, // key -> { mode: 'bar'|'scale', min, max }
  calculatedColumns: [],   // [{ id, name, expr }]
  loading: false,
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
    if (saved && saved.charts) state.charts = saved.charts;
    if (saved && saved.customKpis) state.customKpis = saved.customKpis;
    if (saved && saved.chartOrder) state.chartOrder = saved.chartOrder;
    if (saved && saved.conditionalFmt) state.conditionalFmtRules = saved.conditionalFmt;
  }

  state.columns = columns;
  recoerceAll();
  applyCalculatedColumns();
  state.filters = {};
  state.crossFilter = null;
  state.sort = null;
  state.search = '';
  state.page = 0;
}

function isNumeric(type) {
  return ['integer', 'number', 'currency', 'percent'].includes(type);
}

export function recoerceAll() {
  state.records = state.rawRecords.map((raw) => {
    const rec = {};
    for (const c of state.columns) rec[c.key] = coerce(raw[c.key], c.type);
    return rec;
  });
  applyCalculatedColumns();
}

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

/** Records after filters, cross-filter, search and sort. */
export function derived() {
  let rows = state.records;
  const fEntries = Object.entries(state.filters);
  if (fEntries.length) {
    rows = rows.filter((r) => fEntries.every(([key, f]) => matchFilter(r[key], f)));
  }
  // cross-filter from chart click
  if (state.crossFilter) {
    const { key, value } = state.crossFilter;
    rows = rows.filter((r) => {
      const v = r[key];
      if (value instanceof Date && v instanceof Date) return v.getTime() === value.getTime();
      return v === value || String(v) === String(value);
    });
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
    customKpis: state.customKpis,
    chartOrder: state.chartOrder,
    conditionalFmt: state.conditionalFmtRules,
  };
}

/** Column stats for conditional formatting. */
export function colMinMax(key) {
  let min = Infinity, max = -Infinity;
  for (const r of state.records) {
    const v = r[key];
    if (typeof v === 'number') { if (v < min) min = v; if (v > max) max = v; }
  }
  return { min: min === Infinity ? 0 : min, max: max === -Infinity ? 0 : max };
}

/** Data quality stats for all columns. */
export function dataQuality() {
  const total = state.records.length;
  const cols = visibleColumns();
  let totalBlanks = 0;
  const colStats = cols.map(c => {
    let blanks = 0, mismatches = 0;
    for (const r of state.records) {
      const v = r[c.key];
      if (v == null || v === '') blanks++;
      else if (c.numeric && typeof v !== 'number') mismatches++;
      else if ((c.type === 'date' || c.type === 'datetime') && !(v instanceof Date)) mismatches++;
    }
    totalBlanks += blanks;
    return { key: c.key, name: c.name, type: c.type, blanks, mismatches, total };
  });
  // Duplicate rows (compare all visible columns stringified)
  const seen = new Set();
  let dupes = 0;
  for (const r of state.records) {
    const sig = cols.map(c => String(r[c.key] ?? '')).join('\x00');
    if (seen.has(sig)) dupes++;
    else seen.add(sig);
  }
  return { total, totalBlanks, dupes, colStats };
}

/** Apply calculated columns to records. */
function applyCalculatedColumns() {
  for (const cc of state.calculatedColumns) {
    for (const r of state.records) {
      r[cc.id] = evalExpr(cc.expr, r);
    }
  }
}

/** Simple expression evaluator: supports +, -, *, /, column references in [brackets], numbers. */
export function evalExpr(expr, record) {
  try {
    let e = expr.replace(/\[([^\]]+)\]/g, (_, name) => {
      const v = record[name];
      return typeof v === 'number' ? v : 'NaN';
    });
    // Only allow safe characters
    if (!/^[\d\s+\-*/().NaN]+$/.test(e)) return null;
    const result = Function('"use strict"; return (' + e + ')')();
    return typeof result === 'number' && !Number.isNaN(result) ? Math.round(result * 1e6) / 1e6 : null;
  } catch {
    return null;
  }
}

/** Add a calculated column. */
export function addCalculatedColumn(name, expr) {
  const id = '__calc_' + Date.now();
  const cc = { id, name, expr };
  state.calculatedColumns.push(cc);
  state.columns.push({ key: id, name, originalName: name, type: 'number', numeric: true, format: defaultFormat('number', state.settings), hidden: false, order: state.columns.length, numFmt: '', calculated: true });
  applyCalculatedColumns();
  return cc;
}

export function removeCalculatedColumn(id) {
  state.calculatedColumns = state.calculatedColumns.filter(c => c.id !== id);
  state.columns = state.columns.filter(c => c.key !== id);
  for (const r of state.records) delete r[id];
}
