// Dates at the desk are local (India) calendar days, written yyyy-mm-dd.

const pad = (n: number) => String(n).padStart(2, '0');

export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local calendar day `offset` days from today, as yyyy-mm-dd. */
export function dayFromToday(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return isoDay(d);
}

export function todayIso(): string {
  return dayFromToday(0);
}

/** Parse a stored date or timestamp. Plain yyyy-mm-dd is read as a local day. */
export function parseDate(value: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
}

export function sameDay(value: string | undefined, day: string): boolean {
  return !!value && isoDay(parseDate(value)) === day;
}

export function formatLongDate(d: Date): string {
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** 14 Nov 2026 */
export function formatDay(value: string): string {
  return parseDate(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 09:05 */
export function formatTime(value: string): string {
  return parseDate(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86_400_000);
}

/** Sort key for slots like "09:30 AM". */
export function slotMinutes(slot: string): number {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(slot.trim());
  if (!m) return 0;
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === 'PM') h += 12;
  return h * 60 + Number(m[2]);
}

export const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
