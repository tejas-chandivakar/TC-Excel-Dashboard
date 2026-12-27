// Column type detection from a sample of cell values.

export const TYPES = ['integer', 'number', 'currency', 'percent', 'date', 'datetime', 'boolean', 'category', 'text'];

const isBlank = (v) => v == null || v === '';

/** Detect the type of a column from its values (and optional numFmt hints). */
export function detectColumnType(values, numFmtHint = '') {
  const nonBlank = values.filter((v) => !isBlank(v));
  if (nonBlank.length === 0) return { type: 'text', numeric: false };

  let dates = 0, numbers = 0, ints = 0, bools = 0, strings = 0;
  for (const v of nonBlank) {
    if (v instanceof Date) { dates++; continue; }
    if (typeof v === 'boolean') { bools++; continue; }
    if (typeof v === 'number') {
      numbers++;
      if (Number.isInteger(v)) ints++;
      continue;
    }
    // string: try to coerce
    const s = String(v).trim();
    if (/^(true|false|yes|no)$/i.test(s)) { bools++; continue; }
    const num = parseLooseNumber(s);
    if (num != null) { numbers++; if (Number.isInteger(num)) ints++; continue; }
    strings++;
  }

  const total = nonBlank.length;
  const ratio = (n) => n / total;

  // numFmt hint takes priority when the column is numeric.
  const hint = numFmtHint.toLowerCase();
  if (dates > 0 && ratio(dates) >= 0.6) {
    const hasTime = nonBlank.some((v) => v instanceof Date && (v.getHours() || v.getMinutes() || v.getSeconds()));
    // Time in a numFmt is signalled by an hour token or a ':' — not "mm", which
    // is the month in a date pattern like dd/mm/yyyy.
    const timeInFmt = /h|:/.test(hint);
    return { type: hasTime || timeInFmt ? 'datetime' : 'date', numeric: false };
  }
  if (bools > 0 && ratio(bools) >= 0.8 && strings === 0) return { type: 'boolean', numeric: false };

  if (ratio(numbers) >= 0.7) {
    if (/%/.test(hint)) return { type: 'percent', numeric: true };
    if (/[₹$€£]|rs|inr|usd/.test(hint)) return { type: 'currency', numeric: true };
    if (ratio(ints) >= 0.95) return { type: 'integer', numeric: true };
    return { type: 'number', numeric: true };
  }

  // Few distinct string values → category.
  const distinct = new Set(nonBlank.map((v) => String(v)));
  if (distinct.size <= Math.max(2, Math.min(20, total * 0.5)) && distinct.size <= 50) {
    return { type: 'category', numeric: false };
  }
  return { type: 'text', numeric: false };
}

/** Parse "1,00,000.50", "₹ 1,250", "25%", "(100)" → number, or null. */
export function parseLooseNumber(s) {
  if (typeof s === 'number') return s;
  if (typeof s !== 'string') return null;
  let t = s.trim();
  if (t === '') return null;
  let pct = false, neg = false;
  if (/%$/.test(t)) { pct = true; t = t.replace(/%$/, ''); }
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  t = t.replace(/[₹$€£]|rs\.?|inr|usd/gi, '').replace(/[,\s]/g, '').trim();
  if (t.startsWith('-')) { neg = true; t = t.slice(1); }
  if (!/^\d*\.?\d+$/.test(t)) return null;
  let n = Number(t);
  if (Number.isNaN(n)) return null;
  if (pct) n /= 100;
  return neg ? -n : n;
}

/** Coerce a raw cell value to the target column type. */
export function coerce(value, type) {
  if (isBlank(value)) return null;
  switch (type) {
    case 'integer': case 'number': case 'currency': case 'percent': {
      if (typeof value === 'number') return value;
      return parseLooseNumber(String(value));
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const s = String(value).trim().toLowerCase();
      if (/^(true|yes|1)$/.test(s)) return true;
      if (/^(false|no|0)$/.test(s)) return false;
      return null;
    }
    case 'date': case 'datetime': {
      if (value instanceof Date) return value;
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    default:
      return String(value);
  }
}
