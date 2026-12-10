/** Local calendar date as YYYY-MM-DD, the same shape TMDB uses for air dates. */
export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Parses a TMDB date (YYYY-MM-DD) as a local date, not UTC midnight. */
export function parseISODate(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function episodeCode(season: number, number: number) {
  return `S${String(season).padStart(2, '0')}E${String(number).padStart(2, '0')}`;
}

export function year(date: string | null | undefined) {
  return date ? date.slice(0, 4) : '';
}

export function formatDay(iso: string) {
  const today = todayISO();
  if (iso === today) return 'Today';
  if (iso === todayISO(1)) return 'Tomorrow';
  if (iso === todayISO(-1)) return 'Yesterday';
  const d = parseISODate(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return 'TBA';
  return parseISODate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Days until or since a date, e.g. "in 3 days" or "yesterday". */
export function relativeDays(iso: string) {
  const ms = parseISODate(iso).getTime() - parseISODate(todayISO()).getTime();
  const days = Math.round(ms / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  if (days === -1) return 'yesterday';
  return `${-days} days ago`;
}

/** Splits minutes into months / days / hours, like a "time spent watching" counter. */
export function splitMinutes(total: number) {
  const minutes = Math.round(total);
  const months = Math.floor(minutes / (60 * 24 * 30));
  const days = Math.floor((minutes % (60 * 24 * 30)) / (60 * 24));
  const hours = Math.floor((minutes % (60 * 24)) / 60);
  return { months, days, hours };
}

export function runtime(minutes: number | null | undefined) {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}
