/** The date, the hour and the distance from UTC where someone lives. Null when the time zone is not a real one. */
export function localClock(tz: string, now: number): { day: string; hour: number; ahead: number } | null {
  try {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(now)
        .map((x) => [x.type, x.value]),
    );
    const local = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
    return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, ahead: local - Math.floor(now / 60_000) * 60_000 };
  } catch {
    return null;
  }
}
