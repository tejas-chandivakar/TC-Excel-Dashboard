// Aggregation + statistics helpers shared by KPIs and charts.

export const AGGS = ['sum', 'avg', 'count', 'min', 'max', 'median', 'distinct'];

const nums = (arr) => arr.filter((v) => typeof v === 'number' && !Number.isNaN(v));

export function aggregate(values, fn) {
  const n = nums(values);
  switch (fn) {
    case 'count': return values.filter((v) => v != null && v !== '').length;
    case 'distinct': return new Set(values.filter((v) => v != null && v !== '').map(String)).size;
    case 'sum': return n.reduce((a, b) => a + b, 0);
    case 'avg': return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0;
    case 'min': return n.length ? Math.min(...n) : 0;
    case 'max': return n.length ? Math.max(...n) : 0;
    case 'median': {
      if (!n.length) return 0;
      const s = [...n].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
    default: return 0;
  }
}

/** Group records by one column, aggregating a value column. */
export function groupBy(records, groupKey, valueKey, fn = 'sum') {
  const map = new Map();
  for (const r of records) {
    const g = r[groupKey];
    const label = g instanceof Date ? g.getTime() : (g == null || g === '' ? '(blank)' : g);
    if (!map.has(label)) map.set(label, { label: g, values: [] });
    map.get(label).values.push(valueKey ? r[valueKey] : 1);
  }
  const out = [];
  for (const { label, values } of map.values()) {
    out.push({ label, value: valueKey ? aggregate(values, fn) : values.length });
  }
  return out;
}

/** Column statistics for KPIs. */
export function columnStats(records, key) {
  const values = records.map((r) => r[key]);
  const n = nums(values);
  return {
    count: values.filter((v) => v != null && v !== '').length,
    blanks: values.filter((v) => v == null || v === '').length,
    distinct: new Set(values.filter((v) => v != null && v !== '').map(String)).size,
    sum: aggregate(values, 'sum'),
    avg: aggregate(values, 'avg'),
    min: aggregate(values, 'min'),
    max: aggregate(values, 'max'),
    numericCount: n.length,
  };
}
