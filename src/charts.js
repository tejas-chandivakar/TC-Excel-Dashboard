// SVG charts — no external library, so the bundle stays small and offline.

import { formatNumber, formatValue } from './format.js';

const SVGNS = 'http://www.w3.org/2000/svg';
export const PALETTE = ['#6366f1', '#10b981', '#f59e0b', '#ef4444', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84cc16'];

function svg(tag, attrs = {}, children = []) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  for (const c of [].concat(children)) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}

function niceTicks(min, max, count = 5) {
  if (min === max) { min = Math.min(0, min); max = max || 1; }
  const range = max - min;
  const step = Math.pow(10, Math.floor(Math.log10(range / count)));
  const err = (count * step) / range;
  let mult = 1;
  if (err <= 0.15) mult = 10; else if (err <= 0.35) mult = 5; else if (err <= 0.75) mult = 2;
  const s = step * mult;
  const niceMin = Math.floor(min / s) * s;
  const niceMax = Math.ceil(max / s) * s;
  const ticks = [];
  for (let v = niceMin; v <= niceMax + s / 2; v += s) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

function frame(w, h) {
  return svg('svg', { viewBox: `0 0 ${w} ${h}`, class: 'chart-svg', preserveAspectRatio: 'xMidYMid meet' });
}

function tip(root) {
  const g = svg('g', { class: 'chart-tip', style: 'opacity:0;pointer-events:none' });
  const rect = svg('rect', { rx: 6, fill: 'var(--tip-bg)', height: 24 });
  const text = svg('text', { fill: 'var(--tip-fg)', 'font-size': 12, x: 8, y: 16 });
  g.append(rect, text);
  root.append(g);
  return (x, y, label) => {
    if (label == null) { g.style.opacity = 0; return; }
    text.textContent = label;
    const wTxt = label.length * 6.6 + 16;
    rect.setAttribute('width', wTxt);
    const tx = Math.max(2, Math.min(x - wTxt / 2, root.viewBox.baseVal.width - wTxt - 2));
    g.setAttribute('transform', `translate(${tx},${Math.max(2, y - 30)})`);
    g.style.opacity = 1;
  };
}

const PAD = { l: 52, r: 16, t: 14, b: 42 };

export function lineChart(data, { yType = 'number', yFmt = {}, xFmt = {}, color = PALETTE[0], w = 640, h = 320, onCrossFilter } = {}) {
  const root = frame(w, h);
  if (!data.length) return empty(root);
  const iw = w - PAD.l - PAD.r, ih = h - PAD.t - PAD.b;
  const ys = data.map((d) => d.value);
  const ticks = niceTicks(Math.min(0, ...ys), Math.max(...ys, 0));
  const yMin = ticks[0], yMax = ticks[ticks.length - 1];
  const x = (i) => PAD.l + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v) => PAD.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;

  for (const t of ticks) {
    const yy = y(t);
    root.append(svg('line', { x1: PAD.l, x2: w - PAD.r, y1: yy, y2: yy, class: 'grid' }));
    root.append(svg('text', { x: PAD.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'axis', 'font-size': 11 }, formatNumber(t, { decimals: 0 })));
  }
  const dPath = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join(' ');
  const area = `${dPath} L${x(data.length - 1)},${y(yMin)} L${x(0)},${y(yMin)} Z`;
  root.append(svg('path', { d: area, fill: color, 'fill-opacity': 0.08 }));
  root.append(svg('path', { d: dPath, fill: 'none', stroke: color, 'stroke-width': 2.5 }));

  const setTip = tip(root);
  data.forEach((d, i) => {
    const cx = x(i), cy = y(d.value);
    const dot = svg('circle', { cx, cy, r: 3.5, fill: color, class: 'dot' });
    dot.addEventListener('mouseenter', () => setTip(cx, cy, `${labelText(d.label, xFmt)}: ${formatValue(d.value, yType, yFmt)}`));
    dot.addEventListener('mouseleave', () => setTip(null));
    if (onCrossFilter) dot.addEventListener('click', () => onCrossFilter(d.label));
    root.append(dot);
    if (i % Math.ceil(data.length / 8) === 0 || i === data.length - 1) {
      root.append(svg('text', { x: cx, y: h - PAD.b + 16, 'text-anchor': 'middle', class: 'axis', 'font-size': 10 }, labelText(d.label, xFmt, true)));
    }
  });
  return root;
}

export function areaChart(data, opts = {}) {
  // Area chart is a line chart with heavier fill
  const root = lineChart(data, { ...opts });
  // Find the fill path and increase opacity
  const fill = root.querySelector('path[fill-opacity]');
  if (fill) fill.setAttribute('fill-opacity', '0.25');
  return root;
}

export function barChart(data, { yType = 'number', yFmt = {}, xFmt = {}, color = PALETTE[0], w = 640, h = 320, horizontal = false, onCrossFilter, activeCF } = {}) {
  const root = frame(w, h);
  if (!data.length) return empty(root);

  if (horizontal) return horizontalBarChart(data, { yType, yFmt, xFmt, color, w, h, onCrossFilter, activeCF });

  const iw = w - PAD.l - PAD.r, ih = h - PAD.t - PAD.b;
  const vals = data.map((d) => d.value);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(...vals, 0));
  const vMin = ticks[0], vMax = ticks[ticks.length - 1];
  const setTip = tip(root);
  const band = iw / data.length;
  const bw = Math.min(band * 0.7, 60);

  for (const t of ticks) {
    const yy = PAD.t + ih - ((t - vMin) / (vMax - vMin || 1)) * ih;
    root.append(svg('line', { x1: PAD.l, x2: w - PAD.r, y1: yy, y2: yy, class: 'grid' }));
    root.append(svg('text', { x: PAD.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'axis', 'font-size': 11 }, formatNumber(t, { decimals: 0 })));
  }
  data.forEach((d, i) => {
    const t = (d.value - vMin) / (vMax - vMin || 1);
    const bx = PAD.l + i * band + (band - bw) / 2;
    const bh = t * ih;
    const by = PAD.t + ih - bh;
    const isActive = activeCF != null && String(d.label) === String(activeCF);
    const rect = svg('rect', { x: bx, y: by, width: bw, height: Math.max(0, bh), rx: 4, fill: color, class: 'bar' + (isActive ? ' cf-active' : '') });
    rect.addEventListener('mouseenter', () => setTip(bx + bw / 2, by, `${labelText(d.label, xFmt)}: ${formatValue(d.value, yType, yFmt)}`));
    rect.addEventListener('mouseleave', () => setTip(null));
    if (onCrossFilter) rect.addEventListener('click', () => onCrossFilter(d.label));
    root.append(rect);
    if (data.length <= 15) {
      root.append(svg('text', { x: bx + bw / 2, y: h - PAD.b + 16, 'text-anchor': 'middle', class: 'axis', 'font-size': 10 }, labelText(d.label, xFmt, true)));
    }
  });
  return root;
}

function horizontalBarChart(data, { yType, yFmt, xFmt, color, w, h, onCrossFilter, activeCF }) {
  const padL = 100, padR = 16, padT = 14, padB = 24;
  const root = frame(w, h);
  const iw = w - padL - padR, ih = h - padT - padB;
  const vals = data.map(d => d.value);
  const vMax = Math.max(...vals, 0);
  const ticks = niceTicks(0, vMax);
  const maxTick = ticks[ticks.length - 1] || 1;
  const band = ih / data.length;
  const bh = Math.min(band * 0.7, 30);
  const setTip = tip(root);

  for (const t of ticks) {
    const xx = padL + (t / maxTick) * iw;
    root.append(svg('line', { x1: xx, x2: xx, y1: padT, y2: h - padB, class: 'grid' }));
    root.append(svg('text', { x: xx, y: h - padB + 14, 'text-anchor': 'middle', class: 'axis', 'font-size': 10 }, formatNumber(t, { decimals: 0 })));
  }
  data.forEach((d, i) => {
    const by = padT + i * band + (band - bh) / 2;
    const bw = Math.max(0, (d.value / maxTick) * iw);
    const isActive = activeCF != null && String(d.label) === String(activeCF);
    const rect = svg('rect', { x: padL, y: by, width: bw, height: bh, rx: 4, fill: color, class: 'bar' + (isActive ? ' cf-active' : '') });
    rect.addEventListener('mouseenter', () => setTip(padL + bw, by, `${labelText(d.label, xFmt)}: ${formatValue(d.value, yType, yFmt)}`));
    rect.addEventListener('mouseleave', () => setTip(null));
    if (onCrossFilter) rect.addEventListener('click', () => onCrossFilter(d.label));
    root.append(rect);
    root.append(svg('text', { x: padL - 6, y: by + bh / 2 + 4, 'text-anchor': 'end', class: 'axis', 'font-size': 10 }, labelText(d.label, xFmt, true)));
  });
  return root;
}

export function donutChart(data, { yType = 'number', yFmt = {}, w = 640, h = 320, onCrossFilter, activeCF } = {}) {
  const root = frame(w, h);
  if (!data.length) return empty(root);
  const cx = h / 2 + 10, cy = h / 2, rOut = Math.min(h, w) / 2 - 24, rIn = rOut * 0.58;
  const total = data.reduce((a, d) => a + (d.value || 0), 0) || 1;
  const setTip = tip(root);
  let a0 = -Math.PI / 2;
  data.forEach((d, i) => {
    const frac = (d.value || 0) / total;
    const a1 = a0 + frac * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (r, a) => `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
    const path = `M${p(rOut, a0)} A${rOut},${rOut} 0 ${large} 1 ${p(rOut, a1)} L${p(rIn, a1)} A${rIn},${rIn} 0 ${large} 0 ${p(rIn, a0)} Z`;
    const col = PALETTE[i % PALETTE.length];
    const isActive = activeCF != null && String(d.label) === String(activeCF);
    const seg = svg('path', { d: path, fill: col, class: 'seg' + (isActive ? ' cf-active' : '') });
    seg.addEventListener('mouseenter', () => setTip(cx, cy - rOut, `${d.label}: ${formatValue(d.value, yType, yFmt)} (${(frac * 100).toFixed(1)}%)`));
    seg.addEventListener('mouseleave', () => setTip(null));
    if (onCrossFilter) seg.addEventListener('click', () => onCrossFilter(d.label));
    root.append(seg);
    a0 = a1;
  });
  root.append(svg('text', { x: cx, y: cy - 4, 'text-anchor': 'middle', 'font-size': 13, class: 'axis' }, 'Total'));
  root.append(svg('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', 'font-size': 16, 'font-weight': 600, fill: 'var(--fg)' }, formatNumber(total, { decimals: 0 })));
  const lx = cx + rOut + 24;
  data.slice(0, 10).forEach((d, i) => {
    const ly = cy - rOut + i * 22 + 6;
    root.append(svg('rect', { x: lx, y: ly, width: 12, height: 12, rx: 3, fill: PALETTE[i % PALETTE.length] }));
    root.append(svg('text', { x: lx + 18, y: ly + 11, 'font-size': 12, class: 'axis' }, truncate(String(d.label), 16)));
  });
  return root;
}

export function scatterChart(data, { xType = 'number', yType = 'number', xFmt = {}, yFmt = {}, color = PALETTE[0], w = 640, h = 320 } = {}) {
  const root = frame(w, h);
  if (!data.length) return empty(root);
  const iw = w - PAD.l - PAD.r, ih = h - PAD.t - PAD.b;
  const xs = data.map((d) => d.x), ys = data.map((d) => d.y);
  const xt = niceTicks(Math.min(...xs), Math.max(...xs)), yt = niceTicks(Math.min(...ys), Math.max(...ys));
  const xMin = xt[0], xMax = xt[xt.length - 1], yMin = yt[0], yMax = yt[yt.length - 1];
  const X = (v) => PAD.l + ((v - xMin) / (xMax - xMin || 1)) * iw;
  const Y = (v) => PAD.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
  for (const t of yt) {
    const yy = Y(t);
    root.append(svg('line', { x1: PAD.l, x2: w - PAD.r, y1: yy, y2: yy, class: 'grid' }));
    root.append(svg('text', { x: PAD.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'axis', 'font-size': 11 }, formatNumber(t, { decimals: 0 })));
  }
  for (const t of xt) {
    root.append(svg('text', { x: X(t), y: h - PAD.b + 16, 'text-anchor': 'middle', class: 'axis', 'font-size': 10 }, formatNumber(t, { decimals: 0 })));
  }
  const setTip = tip(root);
  data.forEach((d) => {
    const c = svg('circle', { cx: X(d.x), cy: Y(d.y), r: 4, fill: color, 'fill-opacity': 0.65, class: 'dot' });
    c.addEventListener('mouseenter', () => setTip(X(d.x), Y(d.y), `${formatValue(d.x, xType, xFmt)}, ${formatValue(d.y, yType, yFmt)}`));
    c.addEventListener('mouseleave', () => setTip(null));
    root.append(c);
  });
  return root;
}

function labelText(label, fmt, short = false) {
  if (label instanceof Date) {
    const s = `${label.getDate()}/${label.getMonth() + 1}`;
    return short ? s : `${label.getDate()}/${label.getMonth() + 1}/${label.getFullYear()}`;
  }
  const s = String(label ?? '');
  return short ? truncate(s, 10) : s;
}
function truncate(s, n) { return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
function empty(root) {
  const vb = root.viewBox.baseVal;
  root.append(svg('text', { x: vb.width / 2, y: vb.height / 2, 'text-anchor': 'middle', class: 'axis', 'font-size': 13 }, 'No data'));
  return root;
}
