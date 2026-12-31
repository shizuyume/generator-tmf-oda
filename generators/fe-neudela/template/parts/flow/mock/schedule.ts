// When a flow with a schedule begins next, by the clock of this computer: as the orchestrator reckons it (rules/schedule.go).

export interface Schedule { every: 'day' | 'week' | 'month'; on?: (string | number)[]; at: string }

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function nextOf({ every, on = [], at }: Schedule, after = new Date()): Date | null {
  const [hour, minute] = at.split(':').map(Number);
  for (let i = 0; i < 64; i += 1) {
    const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i, hour, minute);
    const last = new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();
    // a month without that day has its last one instead
    const is = every === 'day' || (every === 'week' ? on.includes(DAYS[day.getDay()]) : on.some((n) => Math.min(Number(n), last) === day.getDate()));
    if (is && day > after) return day;
  }
  return null;
}
