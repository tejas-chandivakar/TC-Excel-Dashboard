// Settings + per-file format memory, persisted in localStorage.

const KEY = 'excel-dashboard:settings:v1';
const FILE_KEY = 'excel-dashboard:files:v1';

export const DEFAULT_SETTINGS = {
  theme: 'light',          // 'light' | 'dark'
  locale: 'en-IN',         // 'en-IN' | 'en-US'
  currency: 'INR',
  datePattern: 'DD/MM/YYYY',
  pageSize: 25,
  rememberFormats: true,   // remember column formats per file name
  autoCharts: true,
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

/** Remember the per-column format config keyed by file+sheet name. */
export function saveFileConfig(fileKey, config) {
  try {
    const all = readFiles();
    all[fileKey] = { ...config, savedAt: Date.now() };
    // keep only the latest 30 files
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
