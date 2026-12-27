// Export: Excel (.xlsx), CSV, and chart PNG — all client-side via WebToXL.

import { Workbook, toCsv } from 'webtoxl';
import { formatValue } from './format.js';

/** Build an array-of-objects for export, with display values or raw values. */
function rowsForExport(columns, records, { formatted }) {
  return records.map((r) => {
    const obj = {};
    for (const c of columns) {
      const v = r[c.key];
      obj[c.name] = formatted ? formatValue(v, c.type, c.format) : exportRaw(v);
    }
    return obj;
  });
}
function exportRaw(v) {
  if (v instanceof Date) return v;
  return v;
}

/** Download modified data as .xlsx (keeps real numbers/dates). */
export async function exportXlsx(columns, records, fileName) {
  const wb = new Workbook();
  const ws = wb.addSheet('Dashboard');
  // header
  columns.forEach((c, i) => { ws.cell(1, i + 1).value = c.name; });
  // data
  records.forEach((r, ri) => {
    columns.forEach((c, ci) => {
      const v = r[c.key];
      if (v == null) return;
      const cell = ws.cell(ri + 2, ci + 1);
      cell.value = v;
      applyNumFmt(cell, c);
    });
  });
  const bytes = await wb.toUint8ArrayAsync();
  download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), baseName(fileName) + '-dashboard.xlsx');
}

function applyNumFmt(cell, c) {
  try {
    if (c.type === 'currency') cell.numFmt = '"₹"#,##0.00';
    else if (c.type === 'percent') cell.numFmt = '0.0%';
    else if (c.type === 'date') cell.numFmt = 'dd/mm/yyyy';
    else if (c.type === 'datetime') cell.numFmt = 'dd/mm/yyyy hh:mm';
    else if (c.type === 'integer') cell.numFmt = '#,##0';
    else if (c.type === 'number') cell.numFmt = '#,##0.00';
  } catch {}
}

/** Download as CSV (formatted display values, so ₹/%/dates look right). */
export function exportCsv(columns, records, fileName) {
  const rows = rowsForExport(columns, records, { formatted: true });
  const header = columns.map((c) => c.name);
  const aoa = [header, ...rows.map((r) => header.map((h) => r[h] ?? ''))];
  const csv = toCsv(aoa);
  download(new Blob(['\ufeff' + csv, ], { type: 'text/csv;charset=utf-8' }), baseName(fileName) + '-dashboard.csv');
}

/** Save an SVG chart as a PNG image. */
export function exportChartPng(svgEl, name = 'chart') {
  const clone = svgEl.cloneNode(true);
  const vb = svgEl.viewBox.baseVal;
  const scale = 2;
  clone.setAttribute('width', vb.width * scale);
  clone.setAttribute('height', vb.height * scale);
  // inline the computed theme colors so the PNG matches what's on screen
  inlineColors(svgEl, clone);
  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = vb.width * scale; canvas.height = vb.height * scale;
    const ctx = canvas.getContext('2d');
    const bg = getComputedStyle(document.body).getPropertyValue('--surface').trim() || '#fff';
    ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((blob) => { download(blob, name + '.png'); URL.revokeObjectURL(url); });
  };
  img.src = url;
}

function inlineColors(src, clone) {
  const cs = getComputedStyle(document.body);
  const vars = ['--fg', '--muted', '--border', '--surface', '--tip-bg', '--tip-fg'];
  const map = Object.fromEntries(vars.map((v) => [v, cs.getPropertyValue(v).trim()]));
  const walk = (el) => {
    for (const attr of ['fill', 'stroke']) {
      const val = el.getAttribute && el.getAttribute(attr);
      if (val && val.startsWith('var(')) {
        const key = val.slice(4, -1).split(',')[0].trim();
        if (map[key]) el.setAttribute(attr, map[key]);
      }
    }
    [...(el.children || [])].forEach(walk);
  };
  walk(clone);
}

function baseName(f) { return (f || 'data').replace(/\.[^.]+$/, ''); }

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
