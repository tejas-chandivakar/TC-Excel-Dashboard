// Settings + per-file format memory, persisted in localStorage.

const KEY = 'excel-dashboard:settings:v1';
const FILE_KEY = 'excel-dashboard:files:v1';

export const DEFAULT_SETTINGS = {
  theme: 'light',
  locale: 'en-IN',
  currency: 'INR',
  datePattern: 'DD/MM/YYYY',
  pageSize: 25,
  rememberFormats: true,
  autoCharts: true,
  fontSize: 'normal',    // 'sm' | 'normal' | 'lg' | 'xl'
  density: 'normal',     // 'compact' | 'normal' | 'comfortable'
  conditionalFmt: true,  // show colour bars in numeric columns
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
}

export function saveFileConfig(fileKey, config) {
  try {
    const all = readFiles();
    all[fileKey] = { ...config, savedAt: Date.now() };
    const keys = Object.keys(all).sort((a, b) => all[b].savedAt - all[a].savedAt);
    for (const k of keys.slice(30)) delete all[k];
    localStorage.setItem(FILE_KEY, JSON.stringify(all));
  } catch {}
}

export function loadFileConfig(fileKey) {
  try {
    return readFiles()[fileKey] || null;
  } catch {
    return null;
  }
}

function readFiles() {
  const raw = localStorage.getItem(FILE_KEY);
  return raw ? JSON.parse(raw) : {};
}

export function clearAllStored() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(FILE_KEY); } catch {}
}

/** Export full dashboard config as JSON blob. */
export function exportConfig(state) {
  const data = {
    version: 2,
    settings: state.settings,
    fileConfig: { key: state.fileName + '::' + state.sheetName, columns: state.columns.map(c => ({ key: c.key, name: c.name, type: c.type, hidden: c.hidden, order: c.order, format: c.format })), charts: state.charts, customKpis: state.customKpis || [], chartOrder: state.chartOrder || [], conditionalFmt: state.conditionalFmtRules || {} },
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'dashboard-config.json';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Import config JSON and return parsed data (or null). */
export function importConfig(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      try { resolve(JSON.parse(reader.result)); } catch { resolve(null); }
    };
    reader.onerror = () => resolve(null);
    reader.readAsText(file);
  });
}
