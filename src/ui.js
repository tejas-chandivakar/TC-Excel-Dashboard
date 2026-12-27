// Dialog + toast primitives.

import { el, icon } from './dom.js';

export function openDialog({ title, body, footer, wide = false }) {
  const overlay = el('div', { class: 'overlay' });
  const close = () => overlay.remove();
  const dialog = el('div', { class: 'dialog' + (wide ? ' wide' : '') }, [
    el('div', { class: 'dialog-head' }, [
      el('h3', {}, title),
      el('div', { style: { flex: '1' } }),
      el('button', { class: 'btn ghost icon-only', onclick: close }, icon('x')),
    ]),
    el('div', { class: 'dialog-body' }, body),
    footer && el('div', { class: 'dialog-foot' }, footer),
  ]);
  overlay.append(dialog);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
  document.body.append(overlay);
  return { close, dialog };
}

let toastTimer;
export function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { class: 'toast' }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2600);
}
