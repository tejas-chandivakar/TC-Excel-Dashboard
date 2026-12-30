// Main app: orchestration, rendering, events, dialogs.

import './style.css';
import { el, icon, clear } from './dom.js';
import { openDialog, toast } from './ui.js';
import { readFile } from './parse.js';
import {
  state, buildSheet, derived, visibleColumns, orderedColumns, col,
  setColumnType, recoerceAll, fileConfigKey, columnConfigForSave,
  colMinMax, dataQuality, addCalculatedColumn, removeCalculatedColumn, evalExpr,
} from './state.js';
import { formatValue, formatNumber, defaultFormat, DATE_PATTERNS, CURRENCIES } from './format.js';
import { TYPES, coerce } from './detect.js';
import { columnStats, groupBy, AGGS, aggregate } from './aggregate.js';
import { suggestKpis, suggestCharts } from './suggest.js';
import { lineChart, areaChart, barChart, donutChart, scatterChart, PALETTE } from './charts.js';
import { exportXlsx, exportCsv, exportChartPng } from './export.js';
import { saveSettings, saveFileConfig, loadSettings, exportConfig, importConfig } from './settings.js';

const TYPE_LABELS = {
  integer: 'Integer', number: 'Decimal', currency: 'Amount (\u20b9)', percent: 'Percent (%)',
  date: 'Date', datetime: 'Date-time', boolean: 'Yes/No', category: 'Category', text: 'Text',
};
const AGG_LABELS = { sum: 'Total', avg: 'Average', count: 'Count', min: 'Min', max: 'Max', median: 'Median', distinct: 'Distinct' };
const CHART_TYPES = [['bar','Bar'],['line','Line'],['area','Area'],['donut','Donut'],['scatter','Scatter'],['hbar','Horizontal Bar']];
const FONT_SIZES = [['sm','Small'],['normal','Normal'],['lg','Large'],['xl','Larger']];
const DENSITIES = [['compact','Compact'],['normal','Normal'],['comfortable','Comfortable']];

let root;
let fileInput;

export function mount(node) {
  root = node;
  fileInput = el('input', { type: 'file', accept: '.xlsx,.xls,.csv,.tsv,.txt', style: { display: 'none' } });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) { handleFile(fileInput.files[0]); fileInput.value = ''; } });
  document.body.append(fileInput);
  applyTheme();
  applyFontSize();
  applyDensity();
  initKeyboard();
  render();
}

function applyTheme() { document.documentElement.setAttribute('data-theme', state.settings.theme); }
function applyFontSize() {
  const f = state.settings.fontSize || 'normal';
  if (f === 'normal') document.documentElement.removeAttribute('data-font');
  else document.documentElement.setAttribute('data-font', f);
}
function applyDensity() {
  const d = state.settings.density || 'normal';
  if (d === 'normal') document.documentElement.removeAttribute('data-density');
  else document.documentElement.setAttribute('data-density', d);
}

function render() {
  clear(root);
  root.append(renderTopbar());
  const main = el('div', { class: 'main' });
  if (state.loading) { main.append(renderSkeleton()); }
  else if (!state.wb) { main.append(renderDropzone()); }
  else { renderDashboard(main); }
  root.append(main);
}

/* ---- Topbar ---- */
function renderTopbar() {
  const bar = el('div', { class: 'topbar' }, [
    el('div', { class: 'brand' }, [el('span', { class: 'dot' }, '\ud83d\udcca'), 'Excel Dashboard']),
    state.wb && el('span', { class: 'filename' }, state.fileName),
    el('div', { class: 'spacer' }),
  ]);
  if (state.wb) {
    bar.append(
      el('button', { class: 'btn', onclick: openExportMenu, title: 'Export' }, [icon('download'), 'Export']),
      el('button', { class: 'btn', onclick: openColumnManager, title: 'Columns' }, [icon('columns'), 'Columns']),
      el('button', { class: 'btn', onclick: openDataQuality, title: 'Data quality' }, [icon('sparkles'), 'Quality']),
      el('button', { class: 'btn icon-only', onclick: pickFile, title: 'Open another file' }, icon('upload')),
    );
  }
  bar.append(
    el('button', { class: 'btn icon-only', onclick: toggleTheme, title: 'Theme' }, icon(state.settings.theme === 'dark' ? 'sun' : 'moon')),
    el('button', { class: 'btn icon-only', onclick: openSettings, title: 'Settings' }, icon('settings')),
    el('button', { class: 'btn icon-only', onclick: openShortcutsHelp, title: 'Keyboard shortcuts' }, icon('keyboard')),
  );
  return bar;
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  saveSettings(state.settings); applyTheme(); render();
}

/* ---- Skeleton loading ---- */
function renderSkeleton() {
  return el('div', {}, [
    el('div', { class: 'kpi-grid' }, [1,2,3,4].map(() => el('div', { class: 'skeleton skeleton-kpi' }))),
    el('div', { class: 'dash-grid' }, [1,2].map(() => el('div', { class: 'skeleton skeleton-chart' }))),
  ]);
}

/* ---- Dropzone ---- */
function renderDropzone() {
  const zone = el('div', { class: 'dropzone' }, [
    el('div', { class: 'big' }, icon('upload', 28)),
    el('h2', {}, 'Drop your Excel file here'),
    el('p', {}, 'or click to choose'),
    el('button', { class: 'btn primary', onclick: pickFile }, [icon('file'), 'Choose file']),
    el('div', { class: 'hint' }, '.xlsx, .xls*, .csv supported \u00b7 everything stays in your browser, nothing is uploaded'),
  ]);
  const over = (e, on) => { e.preventDefault(); zone.classList.toggle('over', on); };
  zone.addEventListener('dragover', (e) => over(e, true));
  zone.addEventListener('dragleave', (e) => over(e, false));
  zone.addEventListener('drop', (e) => { over(e, false); if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]); });
  zone.addEventListener('click', (e) => { if (e.target === zone) pickFile(); });
  return zone;
}

function pickFile() { fileInput.click(); }

async function handleFile(file) {
  try {
    state.loading = true; render();
    toast('Reading file\u2026');
    const wb = await readFile(file);
    state.wb = wb;
    state.fileName = wb.fileName;
    state.customKpis = [];
    state.chartOrder = [];
    state.hiddenCharts = [];
    state.conditionalFmtRules = {};
    state.calculatedColumns = [];
    buildSheet(0, null);
    state.charts = suggestCharts(state.columns, state.records);
    state.chartOrder = state.charts.map(c => c.id);
    // Auto-enable conditional formatting for numeric columns
    if (state.settings.conditionalFmt) {
      for (const c of state.columns) {
        if (c.numeric) state.conditionalFmtRules[c.key] = { mode: 'bar' };
      }
    }
    state.loading = false;
    document.querySelector('.toast')?.remove();
    render();
  } catch (e) {
    state.loading = false;
    render();
    alertDialog(e.message || String(e));
  }
}

function alertDialog(msg) {
  openDialog({ title: 'Notice', body: el('p', {}, msg), footer: [el('button', { class: 'btn primary', onclick: (e) => e.target.closest('.overlay').remove() }, 'Got it')] });
}

/* ---- Dashboard ---- */
function renderDashboard(main) {
  // Sheet tabs
  if (state.wb.sheetNames.length > 1) {
    main.append(el('div', { class: 'tabs', style: { marginBottom: '0.875rem' } },
      state.wb.sheetNames.map((n, i) => el('div', {
        class: 'tab' + (i === state.sheetIndex ? ' active' : ''),
        onclick: () => { buildSheet(i, null); state.charts = suggestCharts(state.columns, state.records); state.chartOrder = state.charts.map(c => c.id); render(); },
      }, [icon('sheet', 14), n]))));
  }
  main.append(renderHeaderControl());
  main.append(renderFilters());
  main.append(renderKpis());
  main.append(renderChartsSection());
  main.append(renderTableSection());
}

function renderHeaderControl() {
  const wrap = el('div', { class: 'table-toolbar', style: { marginBottom: '0.875rem' } });
  const rows = derived();
  wrap.append(el('span', { style: { color: 'var(--muted)', fontSize: '0.8125rem' } }, `${rows.length} rows \u00b7 ${visibleColumns().length} columns`));
  wrap.append(el('div', { style: { flex: '1' } }));
  // Date quick filters
  const dateCol = state.columns.find(c => (c.type === 'date' || c.type === 'datetime') && !c.hidden);
  if (dateCol) wrap.append(renderDateQuickFilters(dateCol));
  wrap.append(el('label', { class: 'field', style: { flexDirection: 'row', alignItems: 'center', gap: '0.5rem' } }, [
    'Header row:',
    numberInput(state.headerRow, 1, 50, (v) => { buildSheet(state.sheetIndex, v); state.charts = suggestCharts(state.columns, state.records); render(); }),
  ]));
  return wrap;
}

function renderDateQuickFilters(dateCol) {
  const presets = [
    { label: '7d', days: 7 },
    { label: '30d', days: 30 },
    { label: '90d', days: 90 },
    { label: 'YTD', ytd: true },
    { label: 'All', clear: true },
  ];
  const wrap = el('div', { class: 'quick-dates' });
  for (const p of presets) {
    const isActive = state.filters[dateCol.key]?._preset === p.label;
    const btn = el('button', { class: 'btn' + (isActive ? ' active' : ''), onclick: () => {
      if (p.clear) { delete state.filters[dateCol.key]; }
      else {
        const now = new Date();
        let from;
        if (p.ytd) { from = new Date(now.getFullYear(), 0, 1).getTime(); }
        else { from = now.getTime() - p.days * 86400000; }
        state.filters[dateCol.key] = { type: 'date', from, to: now.getTime() + 86400000, _preset: p.label };
      }
      state.page = 0; render();
    } }, p.label);
    wrap.append(btn);
  }
  return wrap;
}

function numberInput(value, min, max, onChange) {
  const inp = el('input', { class: 'input', type: 'number', min, max, value, style: { width: '4.5rem' } });
  inp.addEventListener('change', () => { let v = parseInt(inp.value, 10); if (!v || v < min) v = min; onChange(v); });
  return inp;
}

/* ---- KPIs ---- */
function renderKpis() {
  const rows = derived();
  const autoKpis = suggestKpis(state.columns, rows);
  const grid = el('div', { class: 'kpi-grid' });

  // Auto KPIs
  for (const k of autoKpis) {
    grid.append(renderKpiCard(k, rows, false));
  }
  // Custom KPIs
  for (const k of state.customKpis) {
    grid.append(renderKpiCard(k, rows, true));
  }
  // Add KPI button
  grid.append(el('div', { class: 'kpi-add', onclick: openKpiEditor, tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter') openKpiEditor(); } }, [icon('plus', 16), '+ Add KPI']));
  return grid;
}

function renderKpiCard(k, rows, isCustom) {
  let value, sub = '';
  if (k.kind === 'count') { value = rows.length.toLocaleString('en-IN'); sub = 'after filter'; }
  else if (k.kind === 'distinct') { value = aggregate(rows.map((r) => r[k.col]), 'distinct').toLocaleString('en-IN'); }
  else {
    const vals = rows.map((r) => r[k.col]);
    const agg = aggregate(vals, k.agg);
    const c = k.fmtCol || col(k.col);
    value = formatValue(agg, k.type || c?.type || 'number', c?.format || {});
    sub = AGG_LABELS[k.agg] || '';
  }
  const card = el('div', { class: 'kpi' }, [
    el('div', { class: 'label' }, [icon('sigma', 13), k.label]),
    el('div', { class: 'value' }, value),
    el('div', { class: 'sub' }, sub),
  ]);
  if (isCustom) {
    card.append(el('div', { class: 'kpi-actions' }, [
      el('button', { class: 'btn ghost sm icon-only', title: 'Edit', onclick: (e) => { e.stopPropagation(); openKpiEditor(k); } }, icon('edit', 13)),
      el('button', { class: 'btn ghost sm icon-only', title: 'Remove', onclick: (e) => { e.stopPropagation(); const backup = [...state.customKpis]; state.customKpis = state.customKpis.filter(x => x !== k); render(); toast('KPI removed', { undo: () => { state.customKpis = backup; render(); } }); } }, icon('trash', 13)),
    ]));
  }
  return card;
}

function openKpiEditor(existing) {
  const vis = visibleColumns();
  const numeric = vis.filter(c => c.numeric);
  const draft = existing
    ? { ...existing }
    : { id: 'kpi_' + Date.now(), kind: 'stat', label: numeric[0]?.name || '', col: numeric[0]?.key || '', agg: 'sum', type: numeric[0]?.type || 'number' };
  const body = el('div', { class: 'form-grid' });
  body.append(el('label', { class: 'field' }, ['Label', textInput(draft.label, (v) => draft.label = v)]));
  body.append(el('label', { class: 'field' }, ['Column', selectEl(numeric.map(c => [c.key, c.name]), draft.col, (v) => { draft.col = v; const c = col(v); draft.type = c?.type || 'number'; })]));
  body.append(el('label', { class: 'field' }, ['Aggregation', selectEl(AGGS.map(a => [a, AGG_LABELS[a]]), draft.agg, (v) => draft.agg = v)]));

  const dlg = openDialog({
    title: existing ? 'Edit KPI' : 'Add KPI',
    body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        draft.kind = 'stat';
        draft.fmtCol = col(draft.col);
        if (existing) Object.assign(existing, draft);
        else state.customKpis.push(draft);
        dlg.close(); render(); toast(existing ? 'KPI updated' : 'KPI added');
      } }, 'Save'),
    ],
  });
}

/* ---- Charts ---- */
function renderChartsSection() {
  const wrap = el('div');
  const head = el('div', { class: 'table-toolbar' }, [
    el('span', { class: 'section-title', style: { margin: '0' } }, 'Charts'),
    el('div', { style: { flex: '1' } }),
    el('button', { class: 'btn sm', onclick: () => openChartEditor(null) }, [icon('plus'), 'Add chart']),
  ]);
  wrap.append(head);

  // Hidden charts bar
  const hidden = state.charts.filter(c => state.hiddenCharts.includes(c.id));
  if (hidden.length) {
    const hbar = el('div', { class: 'hidden-cards-bar' }, [
      `${hidden.length} hidden chart${hidden.length > 1 ? 's' : ''}:`,
      ...hidden.map(c => el('button', { class: 'btn sm', onclick: () => { state.hiddenCharts = state.hiddenCharts.filter(id => id !== c.id); render(); } }, chartTitle(c, col(c.x), col(c.y)))),
    ]);
    wrap.append(hbar);
  }

  const grid = el('div', { class: 'dash-grid' });
  // Order charts by chartOrder, then remaining
  const ordered = getOrderedCharts();
  if (!ordered.length) grid.append(el('div', { class: 'empty-note', style: { gridColumn: 'span 2' } }, [el('div', {}, 'No charts visible.'), el('button', { class: 'btn', onclick: () => openChartEditor(null) }, [icon('plus'), 'Add chart'])]));
  for (const c of ordered) grid.append(renderChartCard(c));
  wrap.append(grid);
  initChartDrag(grid);
  return wrap;
}

function getOrderedCharts() {
  const visible = state.charts.filter(c => !state.hiddenCharts.includes(c.id));
  if (!state.chartOrder.length) return visible;
  const byId = new Map(visible.map(c => [c.id, c]));
  const ordered = [];
  for (const id of state.chartOrder) {
    if (byId.has(id)) { ordered.push(byId.get(id)); byId.delete(id); }
  }
  for (const c of byId.values()) ordered.push(c);
  return ordered;
}

function renderChartCard(c) {
  const rows = derived();
  const { svg: chartSvg, title } = buildChart(c, rows);
  const span = c.span || 1;
  const card = el('div', { class: `card chart-card span-${span}`, draggable: 'true', dataset: { chartId: c.id } }, [
    el('div', { class: 'card-head' }, [
      el('span', { class: 'drag-handle', title: 'Drag to reorder' }, icon('move', 14)),
      icon(c.type === 'line' ? 'chart' : c.type === 'area' ? 'area' : c.type === 'bar' ? 'bar' : c.type === 'hbar' ? 'hbar' : c.type === 'donut' ? 'donut' : 'scatter', 16),
      el('h3', {}, title),
      el('div', { class: 'chart-controls' }, [
        el('button', { class: 'btn ghost sm icon-only', title: span === 1 ? 'Expand' : 'Shrink', onclick: () => { c.span = span === 1 ? 2 : 1; render(); } }, icon(span === 1 ? 'columns' : 'grid')),
        el('button', { class: 'btn ghost sm icon-only', title: 'PNG', onclick: () => exportChartPng(chartSvg, title) }, icon('download')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Edit', onclick: () => openChartEditor(c) }, icon('settings')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Hide', onclick: () => { state.hiddenCharts.push(c.id); render(); } }, icon('eyeOff')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Delete', onclick: () => { const backup = { charts: [...state.charts], order: [...state.chartOrder] }; state.charts = state.charts.filter(x => x !== c); state.chartOrder = state.chartOrder.filter(id => id !== c.id); render(); toast('Chart deleted', { undo: () => { state.charts = backup.charts; state.chartOrder = backup.order; render(); } }); } }, icon('trash')),
      ]),
    ]),
    el('div', { class: 'card-body' }, chartSvg),
  ]);
  return card;
}

function buildChart(c, rows) {
  const xCol = c.x ? col(c.x) : null;
  const yCol = c.y ? col(c.y) : null;
  const color = PALETTE[(c.colorIndex || 0) % PALETTE.length];
  const title = chartTitle(c, xCol, yCol);
  const crossFilterCb = (xCol && c.type !== 'scatter') ? (label) => {
    if (state.crossFilter && state.crossFilter.key === c.x && String(state.crossFilter.value) === String(label instanceof Date ? label.getTime() : label)) {
      state.crossFilter = null;
    } else {
      state.crossFilter = { key: c.x, value: label };
    }
    state.page = 0;
    render();
  } : null;
  const activeCF = state.crossFilter?.key === c.x ? state.crossFilter.value : null;

  let chartSvg;
  if (c.type === 'scatter') {
    const data = rows.map((r) => ({ x: r[c.x], y: r[c.y] })).filter((d) => typeof d.x === 'number' && typeof d.y === 'number');
    chartSvg = scatterChart(data, { xType: xCol?.type, yType: yCol?.type, xFmt: xCol?.format, yFmt: yCol?.format, color });
  } else {
    let data = groupBy(rows, c.x, c.y, c.agg || 'sum');
    if (xCol && (xCol.type === 'date' || xCol.type === 'datetime')) {
      data.sort((a, b) => (a.label?.getTime?.() ?? 0) - (b.label?.getTime?.() ?? 0));
    } else {
      data.sort((a, b) => b.value - a.value);
    }
    if (c.type === 'donut') data = data.slice(0, 8);
    else if (c.type !== 'line' && c.type !== 'area') data = data.slice(0, 20);
    const opts = { yType: yCol?.type || 'integer', yFmt: yCol?.format || {}, xFmt: xCol?.format || {}, color, onCrossFilter: crossFilterCb, activeCF };
    if (c.type === 'line') chartSvg = lineChart(data, opts);
    else if (c.type === 'area') chartSvg = areaChart(data, opts);
    else if (c.type === 'donut') chartSvg = donutChart(data, opts);
    else if (c.type === 'hbar') chartSvg = barChart(data, { ...opts, horizontal: true });
    else chartSvg = barChart(data, opts);
  }
  return { svg: chartSvg, title };
}

function chartTitle(c, xCol, yCol) {
  const agg = c.agg ? AGG_LABELS[c.agg] : '';
  if (c.type === 'scatter') return `${xCol?.name} vs ${yCol?.name}`;
  const y = yCol ? `${agg} ${yCol.name}` : 'Count';
  return `${y} \u2014 ${xCol?.name || ''}`;
}

/* ---- Chart drag/drop ---- */
function initChartDrag(grid) {
  let dragId = null;
  grid.addEventListener('dragstart', (e) => {
    const card = e.target.closest('[data-chart-id]');
    if (!card) return;
    dragId = card.dataset.chartId;
    card.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
  });
  grid.addEventListener('dragend', (e) => {
    dragId = null;
    grid.querySelectorAll('.dragging,.drag-over').forEach(el => el.classList.remove('dragging', 'drag-over'));
  });
  grid.addEventListener('dragover', (e) => {
    e.preventDefault();
    const card = e.target.closest('[data-chart-id]');
    if (card && card.dataset.chartId !== dragId) {
      grid.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
      card.classList.add('drag-over');
    }
  });
  grid.addEventListener('drop', (e) => {
    e.preventDefault();
    const card = e.target.closest('[data-chart-id]');
    if (!card || !dragId || card.dataset.chartId === dragId) return;
    const order = getOrderedCharts().map(c => c.id);
    const fromIdx = order.indexOf(dragId);
    const toIdx = order.indexOf(card.dataset.chartId);
    if (fromIdx < 0 || toIdx < 0) return;
    order.splice(fromIdx, 1);
    order.splice(toIdx, 0, dragId);
    state.chartOrder = order;
    render();
  });
}

/* ---- Table ---- */
function renderTableSection() {
  const wrap = el('div');
  const rows = derived();
  const pageSize = state.settings.pageSize;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  if (state.page >= pages) state.page = pages - 1;
  const pageRows = rows.slice(state.page * pageSize, state.page * pageSize + pageSize);
  const vis = visibleColumns();

  const searchInput = el('input', { class: 'input', placeholder: 'Search\u2026', value: state.search, id: 'tbl-search' });
  searchInput.addEventListener('input', () => { state.search = searchInput.value; state.page = 0; render(); });

  wrap.append(el('div', { class: 'table-toolbar' }, [
    el('span', { class: 'section-title', style: { margin: '0' } }, 'Data'),
    el('div', { style: { flex: '1' } }),
    el('button', { class: 'btn sm', onclick: openCalculatedColumnDialog }, [icon('calculator'), 'Calculated']),
    el('button', { class: 'btn sm', onclick: openPivotDialog }, [icon('pivot'), 'Pivot']),
    el('button', { class: 'btn sm', onclick: () => openFilterEditor() }, [icon('filter'), 'Filter']),
    el('div', { class: 'search-box' }, [icon('search'), searchInput]),
  ]));

  if (!rows.length && state.records.length) {
    wrap.append(el('div', { class: 'empty-note' }, [
      el('div', {}, 'No rows match the current filters.'),
      el('button', { class: 'btn', onclick: () => { state.filters = {}; state.crossFilter = null; state.search = ''; render(); } }, 'Clear all filters'),
    ]));
    return wrap;
  }

  const table = el('table', { class: 'data' });
  const thead = el('tr', {}, vis.map((c) => {
    const arrow = state.sort?.key === c.key ? (state.sort.dir === 1 ? ' \u2191' : ' \u2193') : '';
    return el('th', { onclick: () => { toggleSort(c.key); render(); }, title: 'Sort / Dbl-click to format', ondblclick: (e) => { e.stopPropagation(); openFormatDialog(c); } }, [
      el('div', { class: 'th-in' }, [
        el('span', {}, c.name + arrow),
        el('span', { class: 'type-badge' }, TYPE_LABELS[c.type]),
      ]),
    ]);
  }));
  table.append(el('thead', {}, thead));
  const tbody = el('tbody');
  pageRows.forEach((r) => {
    const globalIdx = state.records.indexOf(r);
    tbody.append(el('tr', {}, vis.map((c) => renderCell(r, c, globalIdx))));
  });
  table.append(tbody);
  wrap.append(el('div', { class: 'table-wrap' }, table));

  wrap.append(el('div', { class: 'pagination' }, [
    `${rows.length ? state.page * pageSize + 1 : 0}\u2013${Math.min((state.page + 1) * pageSize, rows.length)} / ${rows.length}`,
    el('button', { class: 'btn sm', disabled: state.page === 0, onclick: () => { state.page--; render(); } }, '\u2039'),
    `${state.page + 1} / ${pages}`,
    el('button', { class: 'btn sm', disabled: state.page >= pages - 1, onclick: () => { state.page++; render(); } }, '\u203a'),
  ]));
  return wrap;
}

function renderCell(r, c, globalIdx) {
  const v = r[c.key];
  const td = el('td', { class: c.numeric ? 'num' : '' }, formatValue(v, c.type, c.format));
  // Conditional formatting
  if (c.numeric && state.conditionalFmtRules[c.key] && typeof v === 'number') {
    const { min, max } = colMinMax(c.key);
    if (max > min) {
      const pct = Math.max(0, Math.min(1, (v - min) / (max - min))) * 100;
      td.classList.add('cf-cell');
      td.append(el('div', { class: 'cf-bar', style: { width: pct + '%', background: `color-mix(in srgb, var(--cf-high) ${pct}%, var(--cf-low))` } }));
    }
  }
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

/* ---- Filters ---- */
function renderFilters() {
  const entries = Object.entries(state.filters);
  const hasCF = !!state.crossFilter;
  if (!entries.length && !hasCF) return el('div', { style: { display: 'none' } });
  const wrap = el('div', { class: 'filters' });
  for (const [key, f] of entries) {
    const c = col(key);
    wrap.append(el('span', { class: 'chip' }, [
      `${c?.name}: ${describeFilter(f)}`,
      el('span', { class: 'x', onclick: () => { delete state.filters[key]; state.page = 0; render(); } }, icon('x', 13)),
    ]));
  }
  if (hasCF) {
    const c = col(state.crossFilter.key);
    const val = state.crossFilter.value;
    const label = val instanceof Date ? formatValue(val, 'date', {}) : String(val);
    wrap.append(el('span', { class: 'chip cf' }, [
      `\u26a1 ${c?.name}: ${label}`,
      el('span', { class: 'x', onclick: () => { state.crossFilter = null; state.page = 0; render(); } }, icon('x', 13)),
    ]));
  }
  if (entries.length || hasCF) {
    wrap.append(el('button', { class: 'btn ghost sm', onclick: () => { state.filters = {}; state.crossFilter = null; render(); } }, 'Clear all'));
  }
  return wrap;
}

function describeFilter(f) {
  if (f.type === 'category') return `${f.values.size} selected`;
  if (f.type === 'range') return `${f.min ?? '\u2212\u221e'} \u2026 ${f.max ?? '\u221e'}`;
  if (f.type === 'date') return f._preset || 'date range';
  return '';
}

function openFilterEditor() {
  const selectable = visibleColumns();
  let chosen = selectable[0];
  const body = el('div');
  const colSel = selectEl(selectable.map((c) => [c.key, c.name]), chosen.key, (k) => { chosen = col(k); renderBody(); });
  body.append(el('label', { class: 'field' }, ['Column', colSel]));
  const dyn = el('div', { style: { marginTop: '0.875rem' } });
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
      dyn.append(el('div', { style: { display: 'grid', gap: '0.375rem', maxHeight: '18.75rem', overflow: 'auto' } }, checks));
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
    title: 'Add filter', body,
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

/* ---- Format dialog ---- */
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
      fmtHost.append(el('div', { style: { color: 'var(--muted)', fontSize: '0.8125rem' } }, 'No format options for this type.'));
    }
  }
  renderFmt();

  const dlg = openDialog({
    title: `Column: ${c.name}`, body,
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

/* ---- Column manager ---- */
function openColumnManager() {
  const body = el('div');
  const list = el('div');
  const cols = orderedColumns();

  function draw() {
    clear(list);
    cols.forEach((c, i) => {
      const row = el('div', { class: 'col-row' + (c.hidden ? ' hidden-col' : '') }, [
        el('span', { class: 'grip' }, icon('move', 16)),
        el('span', { class: 'cname' }, [c.name, el('span', { class: 'type-badge', style: { marginLeft: '0.5rem' } }, TYPE_LABELS[c.type])]),
        el('button', { class: 'btn ghost sm icon-only', title: 'Up', disabled: i === 0, onclick: () => { move(i, -1); } }, icon('up')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Down', disabled: i === cols.length - 1, onclick: () => { move(i, 1); } }, icon('down')),
        el('button', { class: 'btn ghost sm icon-only', title: c.hidden ? 'Show' : 'Hide', onclick: () => { c.hidden = !c.hidden; draw(); } }, icon(c.hidden ? 'eyeOff' : 'eye')),
        el('button', { class: 'btn ghost sm icon-only', title: 'Format', onclick: () => openFormatDialog(c) }, icon('settings')),
        c.calculated ? el('button', { class: 'btn ghost sm icon-only danger', title: 'Remove calculated', onclick: () => { removeCalculatedColumn(c.key); cols.splice(i, 1); draw(); } }, icon('trash')) : null,
      ]);
      list.append(row);
    });
  }
  function move(i, d) {
    const j = i + d; [cols[i], cols[j]] = [cols[j], cols[i]];
    cols.forEach((c, k) => c.order = k); draw();
  }
  draw();
  body.append(list);

  const dlg = openDialog({
    title: 'Arrange columns', wide: true, body,
    footer: [el('button', { class: 'btn primary', onclick: () => { dlg.close(); render(); } }, 'Done')],
  });
}

/* ---- Chart editor ---- */
function openChartEditor(existing) {
  const vis = visibleColumns();
  const draft = existing ? { ...existing } : { type: 'bar', x: vis[0]?.key, y: vis.find(c => c.numeric)?.key || null, agg: 'sum', colorIndex: 0, span: 1 };
  const body = el('div', { class: 'form-grid' });
  const ySelHost = el('div');
  const aggHost = el('div');

  body.append(el('label', { class: 'field' }, ['Type', selectEl(CHART_TYPES, draft.type, (v) => { draft.type = v; sync(); })]));
  body.append(el('label', { class: 'field' }, [draft.type === 'scatter' ? 'X (number)' : 'X (axis)', selectEl(vis.map(c => [c.key, c.name]), draft.x, (v) => draft.x = v)]));
  body.append(el('label', { class: 'field' }, [draft.type === 'scatter' ? 'Y (number)' : 'Y (value)', ySelHost]));
  body.append(el('label', { class: 'field' }, ['Aggregation', aggHost]));
  body.append(el('label', { class: 'field' }, ['Color', colorPicker(draft)]));

  function sync() {
    clear(ySelHost); clear(aggHost);
    const numeric = vis.filter(c => c.numeric);
    if (draft.type === 'scatter') {
      ySelHost.append(selectEl(numeric.map(c => [c.key, c.name]), draft.y, (v) => draft.y = v));
      aggHost.append(el('span', { style: { color: 'var(--muted)', fontSize: '0.8125rem' } }, 'N/A'));
    } else {
      const opts = [['', 'Count'], ...numeric.map(c => [c.key, c.name])];
      ySelHost.append(selectEl(opts, draft.y || '', (v) => draft.y = v || null));
      aggHost.append(selectEl(AGGS.filter(a => a !== 'distinct').map(a => [a, AGG_LABELS[a]]), draft.agg || 'sum', (v) => draft.agg = v));
    }
  }
  sync();

  const dlg = openDialog({
    title: existing ? 'Edit chart' : 'Add chart', body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        if (existing) Object.assign(existing, draft);
        else { draft.id = 'c' + Date.now(); state.charts.push(draft); state.chartOrder.push(draft.id); }
        dlg.close(); render();
      } }, 'Save'),
    ],
  });
}

function colorPicker(draft) {
  const wrap = el('div', { style: { display: 'flex', gap: '0.375rem', flexWrap: 'wrap' } });
  PALETTE.forEach((c, i) => {
    const sw = el('button', { class: 'btn icon-only', style: { background: c, width: '1.625rem', height: '1.625rem', padding: '0', border: (draft.colorIndex || 0) === i ? '2px solid var(--fg)' : '1px solid var(--border)' }, onclick: () => { draft.colorIndex = i; [...wrap.children].forEach((ch, k) => ch.style.border = k === i ? '2px solid var(--fg)' : '1px solid var(--border)'); } });
    wrap.append(sw);
  });
  return wrap;
}

/* ---- Pivot table ---- */
function openPivotDialog() {
  const vis = visibleColumns();
  const cats = vis.filter(c => c.type === 'category' || c.type === 'boolean' || c.type === 'text');
  const nums = vis.filter(c => c.numeric);
  if (!cats.length || !nums.length) { toast('Need at least one category and one numeric column'); return; }

  const draft = { rowKey: cats[0]?.key, colKey: cats[1]?.key || cats[0]?.key, valKey: nums[0]?.key, agg: 'sum' };
  const body = el('div', { class: 'form-grid' });
  body.append(el('label', { class: 'field' }, ['Row field', selectEl(cats.map(c => [c.key, c.name]), draft.rowKey, v => draft.rowKey = v)]));
  body.append(el('label', { class: 'field' }, ['Column field', selectEl(cats.map(c => [c.key, c.name]), draft.colKey, v => draft.colKey = v)]));
  body.append(el('label', { class: 'field' }, ['Value', selectEl(nums.map(c => [c.key, c.name]), draft.valKey, v => draft.valKey = v)]));
  body.append(el('label', { class: 'field' }, ['Aggregation', selectEl(AGGS.filter(a => a !== 'distinct').map(a => [a, AGG_LABELS[a]]), draft.agg, v => draft.agg = v)]));
  const resultHost = el('div', { style: { gridColumn: '1 / -1' } });
  body.append(resultHost);

  function computePivot() {
    clear(resultHost);
    const rows = derived();
    const rKey = draft.rowKey, cKey = draft.colKey, vKey = draft.valKey;
    const rowVals = [...new Set(rows.map(r => String(r[rKey] ?? '(blank)')))].sort();
    const colVals = [...new Set(rows.map(r => String(r[cKey] ?? '(blank)')))].sort();
    const grid = {};
    const rowTotals = {};
    const colTotals = {};
    for (const rv of rowVals) { grid[rv] = {}; rowTotals[rv] = []; for (const cv of colVals) grid[rv][cv] = []; }
    for (const cv of colVals) colTotals[cv] = [];
    for (const r of rows) {
      const rv = String(r[rKey] ?? '(blank)');
      const cv = String(r[cKey] ?? '(blank)');
      const v = r[vKey];
      if (typeof v === 'number') {
        grid[rv][cv].push(v);
        rowTotals[rv].push(v);
        colTotals[cv].push(v);
      }
    }
    const table = el('table', { class: 'pivot' });
    // Header
    table.append(el('thead', {}, el('tr', {}, [el('th', {}, ''), ...colVals.map(cv => el('th', {}, cv)), el('th', {}, 'Total')])));
    // Body
    const tbody = el('tbody');
    for (const rv of rowVals) {
      const tr = el('tr', {}, [
        el('td', { class: 'row-label' }, rv),
        ...colVals.map(cv => el('td', {}, formatNumber(aggregate(grid[rv][cv], draft.agg), { decimals: 0 }))),
        el('td', { class: 'total' }, formatNumber(aggregate(rowTotals[rv], draft.agg), { decimals: 0 })),
      ]);
      tbody.append(tr);
    }
    // Totals row
    const allVals = rows.map(r => r[vKey]).filter(v => typeof v === 'number');
    tbody.append(el('tr', {}, [
      el('td', { class: 'row-label total' }, 'Total'),
      ...colVals.map(cv => el('td', { class: 'total' }, formatNumber(aggregate(colTotals[cv], draft.agg), { decimals: 0 }))),
      el('td', { class: 'total' }, formatNumber(aggregate(allVals, draft.agg), { decimals: 0 })),
    ]));
    table.append(tbody);
    resultHost.append(el('div', { class: 'pivot-wrap' }, table));
  }

  const dlg = openDialog({
    title: 'Pivot Table', wide: true, body,
    footer: [
      el('button', { class: 'btn', onclick: computePivot }, [icon('refresh'), 'Compute']),
      el('button', { class: 'btn primary', onclick: () => dlg.close() }, 'Close'),
    ],
  });
  computePivot();
}

/* ---- Calculated columns ---- */
function openCalculatedColumnDialog() {
  const body = el('div', { class: 'form-grid one' });
  let name = '', expr = '';
  body.append(el('label', { class: 'field' }, ['Column name', textInput('', v => name = v)]));
  body.append(el('label', { class: 'field' }, ['Formula', textInput('', v => expr = v)]));
  body.append(el('div', { style: { color: 'var(--muted)', fontSize: '0.75rem' } }, 'Use [Column Name] to reference columns. Example: [Price] * [Qty]'));
  // Show existing calculated columns
  if (state.calculatedColumns.length) {
    body.append(el('div', { class: 'section-title' }, 'Existing'));
    for (const cc of state.calculatedColumns) {
      body.append(el('div', { class: 'col-row' }, [
        el('span', { class: 'cname' }, [cc.name, el('span', { style: { color: 'var(--muted)', marginLeft: '0.5rem', fontSize: '0.75rem' } }, cc.expr)]),
        el('button', { class: 'btn ghost sm icon-only danger', onclick: () => { removeCalculatedColumn(cc.id); render(); dlg.close(); openCalculatedColumnDialog(); } }, icon('trash')),
      ]));
    }
  }

  const dlg = openDialog({
    title: 'Calculated Column', body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Close'),
      el('button', { class: 'btn primary', onclick: () => {
        if (!name.trim() || !expr.trim()) { toast('Name and formula required'); return; }
        addCalculatedColumn(name.trim(), expr.trim());
        dlg.close(); render(); toast(`Column "${name}" added`);
      } }, 'Add'),
    ],
  });
}

/* ---- Data quality ---- */
function openDataQuality() {
  const q = dataQuality();
  const body = el('div');
  const grid = el('div', { class: 'quality-grid' });
  grid.append(qualityItem('Total rows', q.total, 'ok'));
  grid.append(qualityItem('Blank cells', q.totalBlanks, q.totalBlanks > 0 ? 'warn' : 'ok', q.totalBlanks / (q.total * q.colStats.length || 1)));
  grid.append(qualityItem('Duplicate rows', q.dupes, q.dupes > 0 ? 'warn' : 'ok', q.dupes / (q.total || 1)));
  body.append(grid);

  // Per-column details
  const tbl = el('table', { class: 'data', style: { marginTop: '1rem' } });
  tbl.append(el('thead', {}, el('tr', {}, [el('th', {}, 'Column'), el('th', {}, 'Type'), el('th', {}, 'Blanks'), el('th', {}, 'Mismatches')])));
  const tbody = el('tbody');
  for (const cs of q.colStats) {
    tbody.append(el('tr', {}, [
      el('td', {}, cs.name),
      el('td', {}, TYPE_LABELS[cs.type] || cs.type),
      el('td', { class: 'num' }, cs.blanks.toString()),
      el('td', { class: 'num' }, cs.mismatches.toString()),
    ]));
  }
  tbl.append(tbody);
  body.append(el('div', { class: 'table-wrap' }, tbl));

  openDialog({ title: 'Data Quality', wide: true, body, footer: [el('button', { class: 'btn primary', onclick: (e) => e.target.closest('.overlay').remove() }, 'Close')] });
}

function qualityItem(label, value, cls, ratio) {
  const item = el('div', { class: 'quality-item' }, [
    el('div', { class: 'ql' }, label),
    el('div', { class: 'qv ' + cls }, value.toLocaleString('en-IN')),
  ]);
  if (ratio != null) {
    item.append(el('div', { class: 'quality-bar' }, el('div', { class: 'fill', style: { width: (ratio * 100) + '%', background: cls === 'warn' ? 'var(--warning)' : 'var(--success)' } })));
  }
  return item;
}

/* ---- Settings ---- */
function openSettings() {
  const s = { ...state.settings };
  const body = el('div', { class: 'form-grid' });
  body.append(el('label', { class: 'field' }, ['Theme', selectEl([['light', 'Light'], ['dark', 'Dark']], s.theme, v => s.theme = v)]));
  body.append(el('label', { class: 'field' }, ['Font size', selectEl(FONT_SIZES, s.fontSize || 'normal', v => s.fontSize = v)]));
  body.append(el('label', { class: 'field' }, ['Table density', selectEl(DENSITIES, s.density || 'normal', v => s.density = v)]));
  body.append(el('label', { class: 'field' }, ['Number grouping', selectEl([['en-IN', 'Indian'], ['en-US', 'International']], s.locale, v => s.locale = v)]));
  body.append(el('label', { class: 'field' }, ['Default currency', selectEl(CURRENCIES.map(x => [x, x]), s.currency, v => s.currency = v)]));
  body.append(el('label', { class: 'field' }, ['Default date', selectEl(DATE_PATTERNS.map(p => [p, p]), s.datePattern, v => s.datePattern = v)]));
  body.append(el('label', { class: 'field' }, ['Page size', numberInputRaw(s.pageSize, 5, 500, v => s.pageSize = v)]));
  const rememberCb = el('input', { type: 'checkbox', checked: s.rememberFormats });
  const cfCb = el('input', { type: 'checkbox', checked: s.conditionalFmt });
  body.append(el('label', { class: 'switch', style: { gridColumn: '1 / -1' } }, [rememberCb, 'Remember format settings per file']));
  body.append(el('label', { class: 'switch', style: { gridColumn: '1 / -1' } }, [cfCb, 'Show colour bars in numeric columns']));

  const dlg = openDialog({
    title: 'Settings', body,
    footer: [
      el('button', { class: 'btn', onclick: () => dlg.close() }, 'Cancel'),
      el('button', { class: 'btn primary', onclick: () => {
        s.rememberFormats = rememberCb.checked;
        s.conditionalFmt = cfCb.checked;
        Object.assign(state.settings, s);
        saveSettings(state.settings);
        applyTheme(); applyFontSize(); applyDensity();
        recoerceAll(); dlg.close(); render(); toast('Settings saved');
      } }, 'Save'),
    ],
  });
}

/* ---- Export ---- */
function openExportMenu() {
  const vis = visibleColumns();
  const rows = derived();
  const body = el('div', { style: { display: 'grid', gap: '0.625rem' } }, [
    el('p', { style: { margin: '0 0 0.375rem', color: 'var(--muted)' } }, `${rows.length} rows (after filter) will be exported.`),
    el('button', { class: 'btn', onclick: async (e) => { e.target.closest('.overlay').remove(); await exportXlsx(vis, rows, state.fileName); toast('Excel downloaded'); } }, [icon('download'), 'Excel (.xlsx)']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); exportCsv(vis, rows, state.fileName); toast('CSV downloaded'); } }, [icon('download'), 'CSV']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); window.print(); } }, [icon('file'), 'Print / PDF']),
    el('div', { style: { borderTop: '1px solid var(--border)', paddingTop: '0.625rem' } }),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); saveCurrentConfig(); } }, [icon('save'), 'Save layout in browser']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); exportConfig(state); toast('Config exported'); } }, [icon('download'), 'Export config (.json)']),
    el('button', { class: 'btn', onclick: (e) => { e.target.closest('.overlay').remove(); importConfigDialog(); } }, [icon('import'), 'Import config (.json)']),
  ]);
  openDialog({ title: 'Export', body });
}

function saveCurrentConfig() {
  saveFileConfig(fileConfigKey(), columnConfigForSave());
  toast('Layout saved \u2014 it will come back when you reopen this file');
}

function importConfigDialog() {
  const inp = el('input', { type: 'file', accept: '.json', style: { display: 'none' } });
  inp.addEventListener('change', async () => {
    if (!inp.files[0]) return;
    const data = await importConfig(inp.files[0]);
    if (!data) { toast('Invalid config file'); return; }
    if (data.settings) { Object.assign(state.settings, data.settings); saveSettings(state.settings); applyTheme(); applyFontSize(); applyDensity(); }
    if (data.fileConfig) {
      if (data.fileConfig.columns) {
        const byKey = new Map(data.fileConfig.columns.map(s => [s.key, s]));
        for (const c of state.columns) {
          const s = byKey.get(c.key);
          if (s) { Object.assign(c, { name: s.name ?? c.name, type: s.type ?? c.type, hidden: s.hidden ?? c.hidden, order: s.order ?? c.order, format: s.format ?? c.format }); }
        }
      }
      if (data.fileConfig.charts) state.charts = data.fileConfig.charts;
      if (data.fileConfig.customKpis) state.customKpis = data.fileConfig.customKpis;
      if (data.fileConfig.chartOrder) state.chartOrder = data.fileConfig.chartOrder;
      if (data.fileConfig.conditionalFmt) state.conditionalFmtRules = data.fileConfig.conditionalFmt;
    }
    recoerceAll(); render(); toast('Config imported');
  });
  inp.click();
}

/* ---- Keyboard shortcuts ---- */
function initKeyboard() {
  document.addEventListener('keydown', (e) => {
    // Don't fire in inputs/textareas
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.target.isContentEditable) return;

    if (e.key === '/' || (e.ctrlKey && e.key === 'f')) { e.preventDefault(); document.getElementById('tbl-search')?.focus(); return; }
    if (e.key === 'Escape') { state.crossFilter = null; render(); return; }
    if (e.ctrlKey && e.key === 'o') { e.preventDefault(); pickFile(); return; }
    if (e.key === '?' || (e.shiftKey && e.key === '/')) { openShortcutsHelp(); return; }
    if (e.key === 'd') { toggleTheme(); return; }
    // Page navigation
    if (e.key === 'ArrowLeft' && !e.ctrlKey) { if (state.page > 0) { state.page--; render(); } return; }
    if (e.key === 'ArrowRight' && !e.ctrlKey) { const pages = Math.ceil(derived().length / state.settings.pageSize); if (state.page < pages - 1) { state.page++; render(); } return; }
  });
}

function openShortcutsHelp() {
  const shortcuts = [
    ['/', 'Search table'],
    ['Esc', 'Clear cross-filter'],
    ['Ctrl+O', 'Open file'],
    ['D', 'Toggle dark mode'],
    ['\u2190 / \u2192', 'Previous / next page'],
    ['?', 'Show this help'],
  ];
  const grid = el('div', { class: 'shortcuts-grid' });
  for (const [key, desc] of shortcuts) {
    grid.append(el('span', { class: 'kbd' }, key));
    grid.append(el('span', {}, desc));
  }
  openDialog({ title: 'Keyboard Shortcuts', body: grid, footer: [el('button', { class: 'btn primary', onclick: (e) => e.target.closest('.overlay').remove() }, 'Close')] });
}

/* ---- Small form controls ---- */
function selectEl(options, value, onChange) {
  const opts = Array.isArray(options[0]) ? options : options.map(o => [o, o]);
  const sel = el('select', { class: 'select' }, opts.map(([v, label]) =>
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
