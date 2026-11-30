// Project UTC grid boundaries into logical space without adding time-scale points.
export function futureGridOffsets(last: number, step: number, spacing: number, left: number, right: number) {
  if (![last, step, spacing, left, right].every(Number.isFinite) || step <= 0 || spacing <= 0 || right <= 0) return [];
  const minimum = Math.max(step, 72 * step / spacing);
  const intervals = [60, 300, 900, 1800, 3600, 10800, 21600, 43200, 86400, 604800];
  const interval = intervals.find(value => value >= minimum);
  const from = last + Math.max(0, left) * step;
  const until = last + right * step;
  const offsets: number[] = [];
  if (interval) {
    const origin = interval === 604800 ? 4 * 86400 : 0;
    for (let t = origin + (Math.floor((from - origin) / interval) + 1) * interval; t <= until; t += interval)
      offsets.push((t - last) / step);
  } else {
    const months = [1, 3, 6, 12].find(n => n * 30 * 86400 >= minimum) ?? Math.ceil(minimum / (365 * 86400)) * 12;
    const d = new Date(from * 1000);
    let month = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / months + 1) * months;
    for (;; month += months) {
      const t = Date.UTC(Math.floor(month / 12), month % 12, 1) / 1000;
      if (!Number.isFinite(t) || t > until) break;
      offsets.push((t - last) / step);
    }
  }
  return offsets;
}
