/** 0 → "just now", 47 → "47m", 92 → "1h 32m". */
export function duration(mins: number | null): string {
  if (mins == null) return '—';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

export function allergyIsReal(value?: string | null): boolean {
  const normalized = value?.trim().toLowerCase();
  return Boolean(normalized && !['none', 'none reported', 'none listed', 'n/a'].includes(normalized));
}
