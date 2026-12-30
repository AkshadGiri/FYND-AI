export interface Day { date: Date; conversations: number; documents: number }

/** Conversations started and documents added per local calendar day, oldest first, ending today. */
export function dailyActivity(conversations: { created_at: string }[], documents: { created_at: string }[], days = 14, now = new Date()): Day[] {
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const out = Array.from({ length: days }, (_, i) => ({ date: new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1 - i)), conversations: 0, documents: 0 }));
  const byDay = new Map(out.map((d) => [key(d.date), d]));
  for (const c of conversations) { const d = byDay.get(key(new Date(c.created_at))); if (d) d.conversations++; }
  for (const c of documents) { const d = byDay.get(key(new Date(c.created_at))); if (d) d.documents++; }
  return out;
}
