/** Duration strings from provider metadata, normalized to whole minutes. */
export function durationMinutes(value: unknown): number {
  const text = String(value ?? "").trim();
  const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const hours = /^(\d+)\s*h(?:\s*(\d+)\s*(?:min)?)?$/i.exec(text);
  if (hours) return Number(hours[1]) * 60 + Number(hours[2] ?? 0);
  const minutes = /^(\d+)\s*(?:min(?:utos?)?)?$/i.exec(text);
  return minutes ? Number(minutes[1]) : 0;
}

export function vodDuration(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as Record<string, unknown>;
  for (const source of [body.info, body.movie_data]) {
    if (!source || typeof source !== "object") continue;
    const info = source as Record<string, unknown>;
    const seconds = Number(info.duration_secs);
    const minutes = Number.isFinite(seconds) && seconds > 0
      ? Math.max(1, Math.round(seconds / 60)) : durationMinutes(info.duration);
    if (minutes > 0) return `${minutes} min`;
  }
  return null;
}
