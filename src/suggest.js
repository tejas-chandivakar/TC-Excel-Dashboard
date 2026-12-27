// Decide which KPIs and charts to build automatically from the column types.

let _id = 0;
const uid = () => `c${++_id}`;

export function suggestKpis(columns, records) {
  const numeric = columns.filter((c) => c.numeric && !c.hidden);
  const kpis = [{ kind: 'count', label: 'Total rows', col: null, agg: 'count' }];
  for (const c of numeric.slice(0, 3)) {
    kpis.push({ kind: 'stat', label: c.name, col: c.key, agg: c.type === 'percent' ? 'avg' : 'sum', type: c.type, fmtCol: c });
  }
  // a categorical distinct count if space allows
  const cat = columns.find((c) => c.type === 'category' && !c.hidden);
  if (cat && kpis.length < 4) kpis.push({ kind: 'distinct', label: cat.name + ' (distinct)', col: cat.key, agg: 'distinct' });
  return kpis.slice(0, 4);
}

export function suggestCharts(columns, records) {
  const vis = columns.filter((c) => !c.hidden);
  const dates = vis.filter((c) => c.type === 'date' || c.type === 'datetime');
  const numeric = vis.filter((c) => c.numeric);
  const cats = vis.filter((c) => c.type === 'category' || c.type === 'boolean');
  const charts = [];

  // 1. Date + numeric → line (time series)
  if (dates.length && numeric.length) {
    charts.push(chart('line', dates[0], numeric[0], 'sum'));
  }
  // 2. Category + numeric → bar
  if (cats.length && numeric.length) {
    charts.push(chart('bar', cats[0], numeric[0], 'sum'));
  }
  // 3. Category with few values → donut (share)
  const smallCat = cats.find((c) => distinctCount(records, c.key) <= 8);
  if (smallCat) {
    const val = numeric[0] || null;
    charts.push(chart('donut', smallCat, val, val ? 'sum' : 'count'));
  }
  // 4. Two numerics → scatter (correlation)
  if (numeric.length >= 2) {
    charts.push(chart('scatter', numeric[0], numeric[1], null));
  }
  // 5. second category/numeric bar if we have room and little else
  if (charts.length < 2 && cats.length >= 2 && numeric.length) {
    charts.push(chart('bar', cats[1], numeric[0], 'sum'));
  }
  // fallback: a bar of the first category by count
  if (!charts.length && cats.length) charts.push(chart('bar', cats[0], null, 'count'));
  if (!charts.length && numeric.length) charts.push(chart('bar', numeric[0], null, 'count'));

  return charts.filter(Boolean).slice(0, 4);
}

function chart(type, xcol, ycol, agg) {
  return {
    id: uid(),
    type,
    x: xcol ? xcol.key : null,
    y: ycol ? ycol.key : null,
    agg,
    colorIndex: 0,
  };
}

function distinctCount(records, key) {
  return new Set(records.map((r) => r[key]).filter((v) => v != null && v !== '').map(String)).size;
}
