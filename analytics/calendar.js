const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric',
});

export function localDay(timestamp) {
  const date = new Date(timestamp);
  return [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function calendarDaysAfter(timestamp, days) {
  const date = new Date(timestamp);
  date.setDate(date.getDate() + days);
  return +date;
}

function dayLabel(day) {
  return dateFormat.format(new Date(day + 'T00:00:00'));
}

function weekStart(day) {
  const date = new Date(day + 'T00:00:00');
  date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  return localDay(date);
}

export function studyTime(rows, { from, to } = {}) {
  const totals = { day: new Map(), week: new Map(), month: new Map() };
  let durationMs = 0;
  for (const row of rows) {
    const total = row.durationMs ?? row.activeMs;
    if (!(total > 0)) continue;
    const activity = row.activeByDay ?? { [localDay(row.completedAt ?? row.startedAt)]: total };
    const used = { day: new Set(), week: new Set(), month: new Set() };
    for (const [day, elapsed] of Object.entries(activity)) {
      if (elapsed <= 0 || (from && day < from) || (to && day > to)) continue;
      durationMs += elapsed;
      const keys = { day, week: weekStart(day), month: day.slice(0, 7) };
      for (const [group, date] of Object.entries(keys)) {
        const label = group === 'month' ? date.slice(5) + '/' + date.slice(0, 4) : dayLabel(date);
        const bin = totals[group].get(date) ?? { date, label, durationMs: 0, count: 0 };
        bin.durationMs += elapsed;
        if (!used[group].has(date)) bin.count++;
        used[group].add(date);
        totals[group].set(date, bin);
      }
    }
  }
  const ordered = group => [...totals[group].values()].sort((a, b) => a.date.localeCompare(b.date));
  return { durationMs, day: ordered('day'), week: ordered('week'), month: ordered('month') };
}

export function scoreTrend(attempts) {
  const days = new Map();
  for (const attempt of attempts) {
    const day = localDay(attempt.completedAt);
    const row = days.get(day) ?? { sum: 0, count: 0 };
    row.sum += attempt.score;
    row.count++;
    days.set(day, row);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, { sum, count }]) => ({
    date, label: dayLabel(date), score: sum / count, count,
  }));
}

export function scoreDistribution(attempts) {
  if (!attempts.length) return [];
  const bins = [
    { label: '0 – dưới 2', end: 2, count: 0 },
    { label: '2 – dưới 4', end: 4, count: 0 },
    { label: '4 – dưới 6', end: 6, count: 0 },
    { label: '6 – dưới 8', end: 8, count: 0 },
    { label: '8 – 10', end: Infinity, count: 0 },
  ];
  for (const row of attempts) bins.find(bin => row.score < bin.end).count++;
  return bins.map(({ label, count }) => ({ label, count }));
}
