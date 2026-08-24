import type * as hbsEngine from 'hbs';

// Verdict -> status semantics (good/warning/critical), driving both badge
// color and the icon shown beside it — color is never the only signal.
const VERDICT_STATUS: Record<string, string> = {
  ACCEPTED: 'good',
  REVIEW: 'warning',
  REJECTED: 'critical',
};

const VERDICT_ICON: Record<string, string> = {
  ACCEPTED: 'check',
  REVIEW: 'alert-triangle',
  REJECTED: 'x-circle',
};

// Capture status -> badge semantics. FINAL is the normal case and gets no badge at all
// (every row in the default view is FINAL — badging all of them would be pure noise);
// the discarded ones are neutral rather than alarming, since a retake is expected behaviour,
// not a failure.
const CAPTURE_STATUS_STATUS: Record<string, string> = {
  FINAL: 'good',
  RETAKEN: 'neutral',
  ABANDONED: 'neutral',
};

const CAPTURE_STATUS_ICON: Record<string, string> = {
  FINAL: 'check',
  RETAKEN: 'refresh',
  ABANDONED: 'slash',
};

function confidenceLevel(pct: number): 'good' | 'warning' | 'critical' {
  if (pct >= 90) return 'good';
  if (pct >= 70) return 'warning';
  return 'critical';
}

// Minimal feather-style icon set (24x24, stroke=currentColor) — inlined so
// nothing loads from an external icon font/CDN (keeps the strict CSP intact
// and avoids a network dependency for a handful of glyphs).
const ICONS: Record<string, string> = {
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>',
  grid:
    '<rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect>' +
    '<rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect>',
  list:
    '<line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line>' +
    '<line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line>' +
    '<line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line>',
  check: '<polyline points="20 6 9 17 4 12"></polyline>',
  'alert-triangle':
    '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>' +
    '<line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>',
  'alert-octagon':
    '<polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon>' +
    '<line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line>',
  'alert-circle':
    '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line>' +
    '<line x1="12" y1="16" x2="12.01" y2="16"></line>',
  'x-circle':
    '<circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line>' +
    '<line x1="9" y1="9" x2="15" y2="15"></line>',
  'arrow-up': '<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>',
  'arrow-down': '<line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline>',
  'chevron-left': '<polyline points="15 18 9 12 15 6"></polyline>',
  'chevron-right': '<polyline points="9 18 15 12 9 6"></polyline>',
  minus: '<line x1="5" y1="12" x2="19" y2="12"></line>',
  inbox:
    '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>' +
    '<path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>',
  camera:
    '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>' +
    '<circle cx="12" cy="13" r="4"></circle>',
  refresh:
    '<polyline points="23 4 23 10 17 10"></polyline><polyline points="1 20 1 14 7 14"></polyline>' +
    '<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>',
  slash: '<circle cx="12" cy="12" r="10"></circle><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>',
  layers:
    '<polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>' +
    '<polyline points="2 17 12 22 22 17"></polyline><polyline points="2 12 12 17 22 12"></polyline>',
};

function svgIcon(name: string): string {
  const inner = ICONS[name] ?? ICONS.inbox;
  return (
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ` +
    `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`
  );
}

/** Registers the small set of Handlebars helpers the dashboard views rely on. */
export function registerViewHelpers(hbs: typeof hbsEngine): void {
  hbs.registerHelper('eq', (a: unknown, b: unknown) => a === b);

  hbs.registerHelper('icon', (name: unknown) => new hbs.handlebars.SafeString(svgIcon(String(name))));

  hbs.registerHelper('verdictStatus', (verdict: unknown) =>
    typeof verdict === 'string' ? (VERDICT_STATUS[verdict] ?? '') : '',
  );

  hbs.registerHelper('verdictIcon', (verdict: unknown) =>
    typeof verdict === 'string' ? (VERDICT_ICON[verdict] ?? 'minus') : 'minus',
  );

  hbs.registerHelper('captureStatusStatus', (status: unknown) =>
    typeof status === 'string' ? (CAPTURE_STATUS_STATUS[status] ?? 'neutral') : 'neutral',
  );

  hbs.registerHelper('captureStatusIcon', (status: unknown) =>
    typeof status === 'string' ? (CAPTURE_STATUS_ICON[status] ?? 'minus') : 'minus',
  );

  hbs.registerHelper('formatDate', (value: unknown) => {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(date.getTime())) return '';
    return `${date.toISOString().replace('T', ' ').slice(0, 16)} UTC`;
  });

  hbs.registerHelper('orDash', (value: unknown) =>
    value === null || value === undefined || value === '' ? '—' : value,
  );

  hbs.registerHelper('shortId', (value: unknown) => {
    const s = String(value ?? '');
    return s.length > 8 ? `${s.slice(0, 8)}…` : s;
  });

  // Confidence values are stored as a 0-1 fraction; render as a rounded percentage.
  hbs.registerHelper('pct', (value: unknown) => {
    if (typeof value !== 'number' || Number.isNaN(value)) return null;
    return Math.round(value * 100);
  });

  hbs.registerHelper('confidenceStatus', (value: unknown) => {
    if (typeof value !== 'number' || Number.isNaN(value)) return '';
    return confidenceLevel(Math.round(value * 100));
  });

  hbs.registerHelper('percentOf', (part: unknown, whole: unknown) => {
    const p = Number(part);
    const w = Number(whole);
    if (!Number.isFinite(p) || !Number.isFinite(w) || w <= 0) return 0;
    return Math.round((p / w) * 100);
  });

  // Same as percentOf, but floored at a visible sliver for any nonzero part —
  // used for SVG bar-fill width (0% would otherwise render literally invisible).
  hbs.registerHelper('barWidth', (part: unknown, whole: unknown) => {
    const p = Number(part);
    const w = Number(whole);
    if (!Number.isFinite(p) || !Number.isFinite(w) || w <= 0 || p <= 0) return 0;
    return Math.max(Math.round((p / w) * 100), 2);
  });

  // Fixed categorical slot for the Nth (0-based) row of a breakdown list —
  // never cycled past 8; callers must cap series count before this point.
  hbs.registerHelper('catSlot', (index: unknown) => {
    const i = Number(index);
    return Number.isFinite(i) ? Math.min(Math.max(i, 0), 7) + 1 : 1;
  });

  hbs.registerHelper('deltaIcon', (direction: unknown) => {
    if (direction === 'up') return 'arrow-up';
    if (direction === 'down') return 'arrow-down';
    return 'minus';
  });
}
