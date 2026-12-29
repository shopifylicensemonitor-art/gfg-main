export interface DayCount {
  /** YYYY-MM-DD */
  date: string;
  sent: number;
  failed: number;
}

/** Axis values from 0 up past `max`: round steps, whole numbers, at most 5 lines. */
export function axisTicks(max: number): number[] {
  const rough = Math.max(1, max) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((n) => n * power).find((s) => s >= rough) ?? 10 * power);
  const ticks = [0];
  while (ticks[ticks.length - 1] < Math.max(1, max)) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

/** 1,284 in full; 12K from ten thousand up. */
export function axisLabel(n: number): string {
  return n >= 10000 ? new Intl.NumberFormat(undefined, { notation: 'compact' }).format(n) : n.toLocaleString();
}

/** "Mon", or "Monday 21 Dec". Noon keeps the date on its own day in every time zone. */
export function dayLabel(date: string, long = false): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'short' } : { weekday: 'short' });
}
