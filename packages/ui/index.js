// Shared UI helpers used by apps/web (browser) and importable by tests.
// Pure functions over strings — no DOM dependency — so the same logic backs
// the shop-floor and management views.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const fmt = n => Number(n ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export function pill(status) {
  const bad = /FAIL|CANCELLED|BREAKDOWN|SHORT/.test(status);
  const ok = /RELEASED|IN_PROGRESS|RUNNING|COMPLETED|PASS|ACTIVE/.test(status);
  return `<span class="pill ${bad ? 'bad' : ok ? 'ok' : 'warn'}">${esc(status)}</span>`;
}
