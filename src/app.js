// Main app: orchestration, rendering and events.

import './style.css';
import { el, icon, clear } from './dom.js';
import { openDialog, toast } from './ui.js';
import { readFile } from './parse.js';
import {
  state, buildSheet, derived, visibleColumns, orderedColumns, col,
  setColumnType, recoerceAll, fileConfigKey, columnConfigForSave,
} from './state.js';
import { formatValue, defaultFormat, DATE_PATTERNS, CURRENCIES } from './format.js';
import { TYPES, coerce } from './detect.js';
import { columnStats, groupBy, AGGS, aggregate } from './aggregate.js';
import { suggestKpis, suggestCharts } from './suggest.js';
import { lineChart, barChart, donutChart, scatterChart, PALETTE } from './charts.js';
import { exportXlsx, exportCsv, exportChartPng } from './export.js';
import { saveSettings, saveFileConfig, loadSettings } from './settings.js';

const TYPE_LABELS = {
  integer: 'Integer', number: 'Decimal', currency: 'Amount (₹)', percent: 'Percent (%)',
  date: 'Date', datetime: 'Date-time', boolean: 'Yes/No', category: 'Category', text: 'Text',
};
const AGG_LABELS = { sum: 'Total', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', median: 'Median', distinct: 'Distinct' };

let root;
let fileInput;

export function mount(node) {
  root = node;
  fileInput = el('input', { type: 'file', accept: '.xlsx,.xls,.csv,.tsv,.txt', style: { display: 'none' } });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) { handleFile(fileInput.files[0]); fileInput.value = ''; } });
  document.body.append(fileInput);
  applyTheme();
  render();
}

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
}

function render() {
  clear(root);
  root.append(renderTopbar());
  const main = el('div', { class: 'main' });
  if (!state.wb) main.append(renderDropzone());
  else renderDashboard(main);
  root.append(main);
}

/* ---------------- Topbar ---------------- */
function renderTopbar() {
  const bar = el('div', { class: 'topbar' }, [
    el('div', { class: 'brand' }, [el('span', { class: 'dot' }, '📊'), 'Excel Dashboard']),
    state.wb && el('span', { class: 'filename' }, state.fileName),
    el('div', { class: 'spacer' }),
  ]);
  if (state.wb) {
    bar.append(
      el('button', { class: 'btn', onclick: openExportMenu, title: 'Export' }, [icon('download'), 'Export']),
      el('button', { class: 'btn', onclick: openColumnManager, title: 'Columns' }, [icon('grid'), 'Columns']),
      el('button', { class: 'btn icon-only', onclick: pickFile, title: 'Another file' }, icon('upload')),
    );
  }
  bar.append(
    el('button', { class: 'btn icon-only', onclick: toggleTheme, title: 'Theme' }, icon(state.settings.theme === 'dark' ? 'sun' : 'moon')),
    el('button', { class: 'btn icon-only', onclick: openSettings, title: 'Settings' }, icon('settings')),
  );
  return bar;
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  saveSettings(state.settings);
  applyTheme();
  render();
}

/* ---------------- Dropzone ---------------- */
function renderDropzone() {
  const zone = el('div', { class: 'dropzone' }, [
    el('div', { class: 'big' }, icon('upload', 28)),
    el('h2', {}, 'Drop your Excel file here'),
    el('p', {}, 'or click to choose'),
    el('button', { class: 'btn primary', onclick: pickFile }, [icon('file'), 'Choose file']),
    el('div', { class: 'hint' }, '.xlsx, .xls*, .csv supported · everything stays in your browser, nothing is uploaded'),
  ]);
  const over = (e, on) => { e.preventDefault(); zone.classList.toggle('over', on); };
  zone.addEventListener('dragover', (e) => over(e, true));
  zone.addEventListener('dragleave', (e) => over(e, false));
  zone.addEventListener('drop', (e) => { over(e, false); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); });
  zone.addEventListener('click', (e) => { if (e.target === zone) pickFile(); });
  return zone;
}

function pickFile() {
  fileInput.click();
}

async function handleFile(file) {
  try {
    toast('Reading file…');
    const wb = await readFile(file);
    state.wb = wb;
    state.fileName = wb.fileName;
    buildSheet(0, null);
    state.charts = suggestCharts(state.columns, state.records);
    document.querySelector('.toast')?.remove();
    render();
  } catch (e) {
    alertDialog(e.message || String(e));
  }
}

function alertDialog(msg) {
  openDialog({ title: 'Notice', body: el('p', {}, msg), footer: [el('button', { class: 'btn primary', onclick: (e) => e.target.closest('.overlay').remove() }, 'Got it')] });
}

/* ---------------- Dashboard ---------------- */
function renderDashboard(main) {
  // Sheet tabs
  if (state.wb.sheetNames.length > 1) {
    main.append(el('div', { class: 'tabs', style: { marginBottom: '14px' } },
      state.wb.sheetNames.map((n, i) => el('div', {
        class: 'tab' + (i === state.sheetIndex ? ' active' : ''),
        onclick: () => { buildSheet(i, null); state.charts = suggestCharts(state.columns, state.records); render(); },
      }, [icon('sheet', 14), n]))));
  }

  // Header-row control
  main.append(renderHeaderControl());
  // Active filters
  main.append(renderFilters());
  // KPIs
  main.append(renderKpis());
  // Charts
  main.append(renderChartsSection());
  // Table
  main.append(renderTableSection());
}

function renderHeaderControl() {
  const wrap = el('div', { class: 'table-toolbar', style: { marginBottom: '14px' } });
  wrap.append(el('span', { style: { color: 'var(--muted)', fontSize: '13px' } }, `${state.records.length} rows · ${visibleColumns().length} columns`));
  wrap.append(el('div', { style: { flex: '1' } }));
  wrap.append(el('label', { class: 'field', style: { flexDirection: 'row', alignItems: 'center', gap: '8px' } }, [
    'Header row:',
    numberInput(state.headerRow, 1, 50, (v) => { buildSheet(state.sheetIndex, v); state.charts = suggestCharts(state.columns, state.records); render(); }),
  ]));
  return wrap;
}

function numberInput(value, min, max, onChange) {
  const inp = el('input', { class: 'input', type: 'number', min, max, value, style: { width: '72px' } });
  inp.addEventListener('change', () => { let v = parseInt(inp.value, 10); if (!v || v < min) v = min; onChange(v); });
  return inp;
}

/* ---------------- KPIs ---------------- */
function renderKpis() {
  const rows = derived();
  const kpis = suggestKpis(state.columns, rows);
  const grid = el('div', { class: 'kpi-grid' });
  for (const k of kpis) {
    let value, sub = '';
    if (k.kind === 'count') { value = rows.length.toLocaleString('en-IN'); sub = 'after filter'; }
    else if (k.kind === 'distinct') { value = aggregate(rows.map((r) => r[k.col]), 'distinct').toLocaleString('en-IN'); }
    else {
      const vals = rows.map((r) => r[k.col]);
      const agg = aggregate(vals, k.agg);
      value = formatValue(agg, k.type, k.fmtCol.format);
      sub = AGG_LABELS[k.agg];
    }
    grid.append(el('div', { class: 'kpi' }, [
      el('div', { class: 'label' }, [icon('sigma', 13), k.label]),
      el('div', { class: 'value' }, value),
      el('div', { class: 'sub' }, sub),
    ]));
  }
  return grid;
}

/* ---------------- Charts ---------------- */
function renderChartsSection() {
  const wrap = el('div');
  const head = el('div', { class: 'table-toolbar' }, [
    el('span', { class: 'section-title', style: { margin: '0' } }, 'Charts'),
    el('div', { style: { flex: '1' } }),
    el('button', { class: 'btn sm', onclick: () => openChartEditor(null) }, [icon('plus'), 'Add chart']),
  ]);
  wrap.append(head);
  const grid = el('div', { class: 'chart-grid' });
  if (!state.charts.length) grid.append(el('div', { class: 'empty-note' }, 'No charts yet. Click "Add chart".'));
  for (const c of state.charts) grid.append(renderChartCard(c));
  wrap.append(grid);
  return wrap;
}

function renderChartCard(c) {
  const rows = derived();
  const { svg, title } = buildChart(c, rows);
  const card = el('div', { class: 'card chart-card' }, [
    el('div', { class: 'card-head' }, [
      icon(c.type === 'line' ? 'chart' : c.type === 'bar' ? 'bar' : c.type === 'donut' ? 'donut' : 'scatter', 16),
      el('h3', {}, title),
      el('div', { class: 'chart-controls' }, [
        el('button', { class: 'btn ghost sm icon-only', title: 'PNG', onclick: () => exportChartPng(svg, title) }, icon('download')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Edit', onclick: () => openChartEditor(c) }, icon('settings')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Delete', onclick: () => { state.charts = state.charts.filter((x) => x !== c); render(); } }, icon('trash')),
      ]),
    ]),
    el('div', { class: 'card-body' }, svg),
  ]);
  return card;
}

function buildChart(c, rows) {
  const xCol = c.x ? col(c.x) : null;
  const yCol = c.y ? col(c.y) : null;
  const color = PALETTE[(c.colorIndex || 0) % PALETTE.length];
  const title = chartTitle(c, xCol, yCol);
  let svg;
  if (c.type === 'scatter') {
    const data = rows.map((r) => ({ x: r[c.x], y: r[c.y] })).filter((d) => typeof d.x === 'number' && typeof d.y === 'number');
    svg = scatterChart(data, { xType: xCol?.type, yType: yCol?.type, xFmt: xCol?.format, yFmt: yCol?.format, color });
  } else {
    let data = groupBy(rows, c.x, c.y, c.agg || 'sum');
    if (xCol && (xCol.type === 'date' || xCol.type === 'datetime')) {
      data.sort((a, b) => (a.label?.getTime?.() ?? 0) - (b.label?.getTime?.() ?? 0));
    } else {
      data.sort((a, b) => b.value - a.value);
    }
    if (c.type === 'donut') data = data.slice(0, 8);
    else if (c.type === 'bar') data = data.slice(0, 15);
    const opts = { yType: yCol?.type || 'integer', yFmt: yCol?.format || {}, xFmt: xCol?.format || {}, color };
    svg = c.type === 'line' ? lineChart(data, opts) : c.type === 'donut' ? donutChart(data, opts) : barChart(data, opts);
  }
  return { svg, title };
}

function chartTitle(c, xCol, yCol) {
  const agg = c.agg ? AGG_LABELS[c.agg] : '';
  if (c.type === 'scatter') return `${xCol?.name} vs ${yCol?.name}`;
  const y = yCol ? `${agg} ${yCol.name}` : 'Count';
  return `${y} — ${xCol?.name || ''}`;
}

/* ---------------- Table ---------------- */
function renderTableSection() {
  const wrap = el('div');
  const rows = derived();
  const pageSize = state.settings.pageSize;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  if (state.page >= pages) state.page = pages - 1;
  const pageRows = rows.slice(state.page * pageSize, state.page * pageSize + pageSize);
  const vis = visibleColumns();

  const searchInput = el('input', { class: 'input', placeholder: 'Search…', value: state.search });
  searchInput.addEventListener('input', () => { state.search = searchInput.value; state.page = 0; refreshTableOnly(wrap); });

  wrap.append(el('div', { class: 'table-toolbar' }, [
    el('span', { class: 'section-title', style: { margin: '0' } }, 'Data'),
    el('div', { style: { flex: '1' } }),
    el('button', { class: 'btn sm', onclick: () => openFilterEditor() }, [icon('filter'), 'Filter']),
    el('div', { class: 'search-box' }, [icon('search'), searchInput]),
  ]));

  const table = el('table', { class: 'data' });
  const thead = el('tr', {}, vis.map((c) => {
    const arrow = state.sort?.key === c.key ? (state.sort.dir === 1 ? ' ↑' : ' ↓') : '';
    return el('th', { onclick: () => { toggleSort(c.key); refreshTableOnly(wrap); }, title: 'Sort / Format', ondblclick: () => openFormatDialog(c) }, [
      el('div', { class: 'th-in' }, [
        el('span', {}, c.name + arrow),
        el('span', { class: 'type-badge' }, TYPE_LABELS[c.type]),
      ]),
    ]);
  }));
  table.append(el('thead', {}, thead));
  const tbody = el('tbody');
  pageRows.forEach((r, idx) => {
    const globalIdx = state.records.indexOf(r);
    tbody.append(el('tr', {}, vis.map((c) => renderCell(r, c, globalIdx))));
  });
  table.append(tbody);
  wrap.append(el('div', { class: 'table-wrap' }, table));

  wrap.append(el('div', { class: 'pagination' }, [
    `${rows.length ? state.page * pageSize + 1 : 0}–${Math.min((state.page + 1) * pageSize, rows.length)} / ${rows.length}`,
    el('button', { class: 'btn sm', disabled: state.page === 0, onclick: () => { state.page--; refreshTableOnly(wrap); } }, '‹'),
    `${state.page + 1} / ${pages}`,
    el('button', { class: 'btn sm', disabled: state.page >= pages - 1, onclick: () => { state.page++; refreshTableOnly(wrap); } }, '›'),
  ]));
  wrap._tableHost = true;
  return wrap;
}

function refreshTableOnly(oldWrap) {
  // Re-render KPIs + charts + table together (filters affect all).
  render();
}

function renderCell(r, c, globalIdx) {
  const v = r[c.key];
  const td = el('td', { class: c.numeric ? 'num' : '' }, formatValue(v, c.type, c.format));
  td.addEventListener('dblclick', () => startEdit(td, r, c, globalIdx));
  return td;
}

function startEdit(td, r, c, globalIdx) {
  const raw = state.rawRecords[globalIdx]?.[c.key];
  const current = raw instanceof Date ? formatValue(raw, c.type, c.format) : (raw ?? '');
  clear(td); td.classList.add('editing');
  const inp = el('input', { value: current });
  td.append(inp); inp.focus(); inp.select();
  const commit = () => {
    const val = inp.value;
    if (state.rawRecords[globalIdx]) state.rawRecords[globalIdx][c.key] = val;
    r[c.key] = coerce(val, c.type);
    render();
  };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') render(); });
  inp.addEventListener('blur', commit);
}

function toggleSort(key) {
  if (state.sort?.key === key) state.sort.dir *= -1;
  else state.sort = { key, dir: 1 };
}

/* ---------------- Filters ---------------- */
function renderFilters() {
  const entries = Object.entries(state.filters);
  if (!entries.length) return el('div', { style: { display: 'none' } });
  const wrap = el('div', { class: 'filters' });
  for (const [key, f] of entries) {
    const c = col(key);
    wrap.append(el('span', { class: 'chip' }, [
      `${c?.name}: ${describeFilter(f)}`,
      el('span', { class: 'x', onclick: () => { delete state.filters[key]; state.page = 0; render(); } }, icon('x', 13)),
    ]));
  }
  wrap.append(el('button', { class: 'btn ghost sm', onclick: () => { state.filters = {}; render(); } }, 'Clear all'));
  return wrap;
}

function describeFilter(f) {
  if (f.type === 'category') return `${f.values.size} selected`;
  if (f.type === 'range') return `${f.min ?? '−∞'} … ${f.max ?? '∞'}`;
  if (f.type === 'date') return 'date range';
  return '';
}

function openFilterEditor() {
  const selectable = visibleColumns();
  let chosen = selectable[0];
  const body = el('div');
  const colSel = selectEl(selectable.map((c) => [c.key, c.name]), chosen.key, (k) => { chosen = col(k); renderBody(); });
  body.append(el('label', { class: 'field' }, ['Column', colSel]));
  const dyn = el('div', { style: { marginTop: '14px' } });
  body.append(dyn);

  function renderBody() {
    clear(dyn);
    if (chosen.type === 'category' || chosen.type === 'boolean' || chosen.type === 'text') {
      const values = [...new Set(state.records.map((r) => { const v = r[chosen.key]; return v == null || v === '' ? '(blank)' : String(v); }))].sort().slice(0, 300);
      const existing = state.filters[chosen.key]?.values;
      const checks = values.map((v) => {
        const cb = el('input', { type: 'checkbox', checked: existing ? existing.has(v) : true });
        cb.dataset.val = v;
        return el('label', { class: 'switch', style: { display: 'flex' } }, [cb, v]);
      });
      dyn.append(el('div', { style: { display: 'grid', gap: '6px', maxHeight: '300px', overflow: 'auto' } }, checks));
      dyn._getFilter = () => {
        const sel = new Set(checks.filter((l) => l.querySelector('input').checked).map((l) => l.querySelector('input').dataset.val));
        return sel.size && sel.size < values.length ? { type: 'category', values: sel } : null;
      };
    } else if (chosen.numeric) {
      const minI = el('input', { class: 'input', type: 'number', placeholder: 'Min' });
      const maxI = el('input', { class: 'input', type: 'number', placeholder: 'Max' });
      dyn.append(el('div', { class: 'form-grid' }, [el('label', { class: 'field' }, ['From', minI]), el('label', { class: 'field' }, ['To', maxI])]));
      dyn._getFilter = () => {
        const min = minI.value === '' ? null : Number(minI.value);
        const max = maxI.value === '' ? null : Number(maxI.value);
        return (min != null || max != null) ? { type: 'range', min, max } : null;
      };
    } else if (chosen.type === 'date' || chosen.type === 'datetime') {
      const fromI = el('input', { class: 'input', type: 'date' });
      const toI = el('input', { class: 'input', type: 'date' });
      dyn.append(el('div', { class: 'form-grid' }, [el('label', { class: 'field' }, ['From', fromI]), el('label', { class: 'field' }, ['To', toI])]));
      dyn._getFilter = () => {
        const from = fromI.value ? new Date(fromI.value).getTime() : null;
        const to = toI.value ? new Date(toI.value).getTime() + 86399999 : null;
        return (from != null || to != null) ? { type: 'date', from, to } : null;
      };
    }
  }
  renderBody();

  const dlg = openDialog({
    title: 'Add filter',
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        const f = dyn._getFilter?.();
        if (f) state.filters[chosen.key] = f; else delete state.filters[chosen.key];
        state.page = 0; dlg.close(); render();
      } }, 'Apply'),
    ],
  });
}

/* ---------------- Format dialog (per column) ---------------- */
function openFormatDialog(c) {
  const draft = { type: c.type, name: c.name, format: { ...c.format } };
  const body = el('div', { class: 'form-grid' });
  const fmtHost = el('div', { class: 'form-grid', style: { gridColumn: '1 / -1' } });

  body.append(el('label', { class: 'field' }, ['Name', textInput(draft.name, (v) => draft.name = v)]));
  body.append(el('label', { class: 'field' }, ['Type', selectEl(TYPES.map((t) => [t, TYPE_LABELS[t]]), draft.type, (t) => { draft.type = t; draft.format = defaultFormat(t, state.settings); renderFmt(); })]));
  body.append(fmtHost);

  function renderFmt() {
    clear(fmtHost);
    const t = draft.type;
    if (['integer', 'number', 'currency', 'percent'].includes(t)) {
      fmtHost.append(el('label', { class: 'field' }, ['Decimals', numberInputRaw(draft.format.decimals ?? 2, 0, 6, (v) => draft.format.decimals = v)]));
      if (t !== 'percent') fmtHost.append(el('label', { class: 'field' }, ['Comma', selectEl([['en-IN', 'Indian (1,00,000)'], ['en-US', 'International (100,000)']], draft.format.locale || 'en-IN', (v) => draft.format.locale = v)]));
      if (t === 'currency') fmtHost.append(el('label', { class: 'field' }, ['Currency', selectEl(CURRENCIES.map((x) => [x, x]), draft.format.currency || 'INR', (v) => draft.format.currency = v)]));
    } else if (t === 'date' || t === 'datetime') {
      fmtHost.append(el('label', { class: 'field' }, ['Date format', selectEl(DATE_PATTERNS.map((p) => [p, p]), (draft.format.datePattern || 'DD/MM/YYYY').replace(' HH:mm', ''), (v) => draft.format.datePattern = t === 'datetime' ? v + ' HH:mm' : v)]));
    } else {
      fmtHost.append(el('div', { style: { color: 'var(--muted)', fontSize: '13px' } }, 'No format options for this type.'));
    }
  }
  renderFmt();

  const dlg = openDialog({
    title: `Column: ${c.name}`,
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        if (draft.type !== c.type) setColumnType(c.key, draft.type);
        c.name = draft.name || c.key;
        c.format = draft.format;
        dlg.close(); render(); toast('Format saved');
      } }, 'Save'),
    ],
  });
}

/* ---------------- Column manager ---------------- */
function openColumnManager() {
  const body = el('div');
  const list = el('div');
  const cols = orderedColumns();

  function draw() {
    clear(list);
    cols.forEach((c, i) => {
      const row = el('div', { class: 'col-row' + (c.hidden ? ' hidden-col' : '') }, [
        el('span', { class: 'grip' }, icon('grid', 16)),
        el('span', { class: 'cname' }, [c.name, el('span', { class: 'type-badge', style: { marginLeft: '8px' } }, TYPE_LABELS[c.type])]),
        el('button', { class: 'btn ghost sm icon-only', title: 'Up', disabled: i === 0, onclick: () => { move(i, -1); } }, icon('up')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Down', disabled: i === cols.length - 1, onclick: () => { move(i, 1); } }, icon('down')),
        el('button', { class: 'btn ghost sm icon-only', title: c.hidden ? 'Show' : 'Hide', onclick: () => { c.hidden = !c.hidden; draw(); } }, icon(c.hidden ? 'eyeOff' : 'eye')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Format', onclick: () => openFormatDialog(c) }, icon('settings')),
      ]);
      list.append(row);
    });
  }
  function move(i, d) {
    const j = i + d;
    [cols[i], cols[j]] = [cols[j], cols[i]];
    cols.forEach((c, k) => c.order = k);
    draw();
  }
  draw();
  body.append(list);

  const dlg = openDialog({
    title: 'Arrange columns',
    wide: true,
    body,
    footer: [el('button', { class: 'btn primary', onclick: () => { dlg.close(); render(); } }, 'Done')],
  });
}

/* ---------------- Chart editor ---------------- */
function openChartEditor(existing) {
  const vis = visibleColumns();
  const draft = existing ? { ...existing } : { type: 'bar', x: vis[0]?.key, y: vis.find((c) => c.numeric)?.key || null, agg: 'sum', colorIndex: 0 };
  const body = el('div', { class: 'form-grid' });

  const typeSel = selectEl([['bar', 'Bar'], ['line', 'Line'], ['donut', 'Donut'], ['scatter', 'Scatter']], draft.type, (v) => { draft.type = v; sync(); });
  const xSel = selectEl(vis.map((c) => [c.key, c.name]), draft.x, (v) => draft.x = v);
  const ySelHost = el('div');
  const aggHost = el('div');

  body.append(el('label', { class: 'field' }, ['Type', typeSel]));
  body.append(el('label', { class: 'field' }, [draft.type === 'scatter' ? 'X (number)' : 'X (axis)', xSel]));
  body.append(el('label', { class: 'field' }, [draft.type === 'scatter' ? 'Y (number)' : 'Y (value)', ySelHost]));
  body.append(el('label', { class: 'field' }, ['Aggregation', aggHost]));
  const colorHost = el('label', { class: 'field' }, ['Color', colorPicker(draft)]);
  body.append(colorHost);

  function sync() {
    clear(ySelHost); clear(aggHost);
    const numeric = vis.filter((c) => c.numeric);
    if (draft.type === 'scatter') {
      if (!numeric.find((c) => c.key === draft.x)) draft.x = numeric[0]?.key;
      if (!numeric.find((c) => c.key === draft.y)) draft.y = numeric[1]?.key || numeric[0]?.key;
      // X must be numeric too; rebuild xSel options
      ySelHost.append(selectEl(numeric.map((c) => [c.key, c.name]), draft.y, (v) => draft.y = v));
      aggHost.append(el('span', { style: { color: 'var(--muted)', fontSize: '13px' } }, 'N/A'));
    } else {
      const opts = [['', 'Count'], ...numeric.map((c) => [c.key, c.name])];
      ySelHost.append(selectEl(opts, draft.y || '', (v) => draft.y = v || null));
      aggHost.append(selectEl(AGGS.filter((a) => a !== 'distinct').map((a) => [a, AGG_LABELS[a]]), draft.agg || 'sum', (v) => draft.agg = v));
    }
  }
  sync();

  const dlg = openDialog({
    title: existing ? 'Edit chart' : 'Add chart',
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        if (existing) Object.assign(existing, draft);
        else { draft.id = 'c' + Date.now(); state.charts.push(draft); }
        dlg.close(); render();
      } }, 'Save'),
    ],
  });
}

function colorPicker(draft) {
  const wrap = el('div', { style: { display: 'flex', gap: '6px' } });
  PALETTE.forEach((c, i) => {
    const sw = el('button', { class: 'btn icon-only', style: { background: c, width: '26px', height: '26px', padding: '0', border: (draft.colorIndex || 0) === i ? '2px solid var(--fg)' : '1px solid var(--border)' }, onclick: () => { draft.colorIndex = i; [...wrap.children].forEach((ch, k) => ch.style.border = k === i ? '2px solid var(--fg)' : '1px solid var(--border)'); } });
    wrap.append(sw);
  });
  return wrap;
}

/* ---------------- Settings ---------------- */
function openSettings() {
  const s = state.settings;
  const body = el('div', { class: 'form-grid' });
  body.append(el('label', { class: 'field' }, ['Theme', selectEl([['light', 'Light'], ['dark', 'Dark']], s.theme, (v) => s.theme = v)]));
  body.append(el('label', { class: 'field' }, ['Number grouping', selectEl([['en-IN', 'Indian'], ['en-US', 'International']], s.locale, (v) => s.locale = v)]));
  body.append(el('label', { class: 'field' }, ['Default currency', selectEl(CURRENCIES.map((x) => [x, x]), s.currency, (v) => s.currency = v)]));
  body.append(el('label', { class: 'field' }, ['Default date', selectEl(DATE_PATTERNS.map((p) => [p, p]), s.datePattern, (v) => s.datePattern = v)]));
  body.append(el('label', { class: 'field' }, ['Page size', numberInputRaw(s.pageSize, 5, 500, (v) => s.pageSize = v)]));
  const rememberCb = el('input', { type: 'checkbox', checked: s.rememberFormats });
  body.append(el('label', { class: 'switch', style: { gridColumn: '1 / -1' } }, [rememberCb, 'Remember format settings for this file in the browser']));

  const dlg = openDialog({
    title: 'Settings',
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        s.rememberFormats = rememberCb.checked;
        saveSettings(s); applyTheme(); recoerceAll(); dlg.close(); render(); toast('Settings saved');
      } }, 'Save'),
    ],
  });
}

/* ---------------- Export ---------------- */
function openExportMenu() {
  const vis = visibleColumns();
  const rows = derived();
  const body = el('div', { style: { display: 'grid', gap: '10px' } }, [
    el('p', { style: { margin: '0 0 6px', color: 'var(--muted)' } }, `${rows.length} rows (after filter) will be exported.`),
    el('button', { class: 'btn', onclick: async (e) => { e.target.closest('.overlay').remove(); await exportXlsx(vis, rows, state.fileName); toast('Excel downloaded'); } }, [icon('download'), 'Excel (.xlsx)']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); exportCsv(vis, rows, state.fileName); toast('CSV downloaded'); } }, [icon('download'), 'CSV']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); window.print(); } }, [icon('file'), 'Print / PDF']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); saveCurrentConfig(); } }, [icon('settings'), 'Save this layout in the browser']),
  ]);
  openDialog({ title: 'Export', body });
}

function saveCurrentConfig() {
  saveFileConfig(fileConfigKey(), columnConfigForSave());
  toast('Layout saved — it will come back when you reopen this file');
}

/* ---------------- Small form controls ---------------- */
function selectEl(options, value, onChange) {
  const sel = el('select', { class: 'select' }, options.map(([v, label]) =>
    el('option', { value: v, selected: String(v) === String(value) }, label)));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}
function textInput(value, onChange) {
  const inp = el('input', { class: 'input', value: value ?? '' });
  inp.addEventListener('input', () => onChange(inp.value));
  return inp;
}
function numberInputRaw(value, min, max, onChange) {
  const inp = el('input', { class: 'input', type: 'number', min, max, value });
  inp.addEventListener('change', () => { let v = parseInt(inp.value, 10); if (Number.isNaN(v)) v = min; v = Math.max(min, Math.min(max, v)); inp.value = v; onChange(v); });
  return inp;
}
