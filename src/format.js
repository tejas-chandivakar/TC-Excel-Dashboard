// Value formatting: numbers (Indian/International grouping), currency, percent, dates.

const isBlank = (v) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** Group an integer string "1234567" → "12,34,567" (Indian) or "1,234,567" (Intl). */
function group(intStr, locale) {
  const neg = intStr.startsWith('-');
  let s = neg ? intStr.slice(1) : intStr;
  if (locale === 'en-IN') {
    if (s.length > 3) {
      const last3 = s.slice(-3);
      const rest = s.slice(0, -3);
      s = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
    }
  } else {
    s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  return neg ? '-' + s : s;
}

/** Format a number with grouping and fixed decimals. */
export function formatNumber(n, { decimals = 2, locale = 'en-IN', grouping = true } = {}) {
  if (isBlank(n)) return '';
  const num = typeof n === 'number' ? n : Number(n);
  if (Number.isNaN(num)) return String(n);
  const fixed = num.toFixed(decimals);
  let [intPart, frac] = fixed.split('.');
  intPart = grouping ? group(intPart, locale) : intPart;
  return frac != null ? `${intPart}.${frac}` : intPart;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

/** Format a Date by a simple pattern token string. */
export function formatDate(d, pattern = 'DD/MM/YYYY') {
  if (isBlank(d)) return '';
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return String(d);
  const map = {
    YYYY: date.getFullYear(),
    YY: String(date.getFullYear()).slice(-2),
    MMM: MONTHS[date.getMonth()],
    MM: pad(date.getMonth() + 1),
    M: date.getMonth() + 1,
    DD: pad(date.getDate()),
    D: date.getDate(),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
    ss: pad(date.getSeconds()),
  };
  return pattern.replace(/YYYY|YY|MMM|MM|M|DD|D|HH|mm|ss/g, (t) => map[t]);
}

const CURRENCY_SYMBOL = { INR: '₹', USD: '$', EUR: '€', GBP: '£', JPY: '¥', none: '' };

/**
 * Format one value for display given a column's resolved format options.
 * fmt: { decimals, locale, currency, datePattern, grouping, prefix, suffix }
 */
export function formatValue(value, type, fmt = {}) {
  if (isBlank(value)) return '';
  const {
    decimals, locale = 'en-IN', currency = 'INR',
    datePattern = 'DD/MM/YYYY', grouping = true, prefix = '', suffix = '',
  } = fmt;

  switch (type) {
    case 'integer':
      return prefix + formatNumber(value, { decimals: decimals ?? 0, locale, grouping }) + suffix;
    case 'number':
      return prefix + formatNumber(value, { decimals: decimals ?? 2, locale, grouping }) + suffix;
    case 'currency': {
      const sym = CURRENCY_SYMBOL[currency] ?? '';
      return `${sym}${sym ? ' ' : ''}${formatNumber(value, { decimals: decimals ?? 2, locale, grouping })}${suffix}`;
    }
    case 'percent':
      return prefix + formatNumber(value * 100, { decimals: decimals ?? 1, locale, grouping }) + '%';
    case 'date':
      return formatDate(value, datePattern);
    case 'datetime':
      return formatDate(value, datePattern.includes('HH') ? datePattern : datePattern + ' HH:mm');
    case 'boolean':
      return value ? 'True' : 'False';
    default:
      return String(value);
  }
}

/** Default format options for a detected type. */
export function defaultFormat(type, settings = {}) {
  const locale = settings.locale || 'en-IN';
  const currency = settings.currency || 'INR';
  const datePattern = settings.datePattern || 'DD/MM/YYYY';
  switch (type) {
    case 'integer': return { decimals: 0, locale, grouping: true };
    case 'number': return { decimals: 2, locale, grouping: true };
    case 'currency': return { decimals: 2, locale, currency, grouping: true };
    case 'percent': return { decimals: 1, locale, grouping: false };
    case 'date': return { datePattern };
    case 'datetime': return { datePattern: datePattern + ' HH:mm' };
    default: return {};
  }
}

export const DATE_PATTERNS = ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD', 'DD-MMM-YYYY', 'D MMM YYYY', 'DD/MM/YY'];
export const CURRENCIES = Object.keys(CURRENCY_SYMBOL);
