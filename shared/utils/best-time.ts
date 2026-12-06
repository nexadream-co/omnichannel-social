/**
 * "Jam terbaikmu": the two-hour window of the day in which the creator's own posts get the most views.
 * Pure, so the server and the tests share it. Needs at least MIN_POSTS measured posts and MIN_IN_WINDOW in the winner,
 * and only suggests a window that beats the creator's own average by at least 15%: no data, no suggestion.
 */
export const BEST_TIME_MIN_POSTS = 10
const MIN_IN_WINDOW = 3
const MIN_LIFT = 1.15

export interface BestTime {
  /** Suggested posting time, HH:MM on the workspace clock (the start of the window, on the hour). */
  time: string
  /** Median views in that window divided by the creator's overall median, e.g. 1.6 = 60% more. */
  lift: number
  /** Measured posts in that window. */
  posts: number
  /** Measured posts in total. */
  sample: number
}

/** `hour` is the local hour (0–23) each post went out; `views` its latest views number. */
export function pickBestTime(rows: { hour: number, views: number }[]): BestTime | null {
  if (rows.length < BEST_TIME_MIN_POSTS) return null
  // Medians throughout: one viral post decides neither the winning window nor the baseline it is compared with.
  const baseline = median(rows.map(row => row.views))
  if (baseline <= 0) return null
  let best: { start: number, typical: number, posts: number } | null = null
  // Windows start on even hours: 00–02, 02–04 … 22–24. Night windows (00–06) are never suggested.
  for (let start = 6; start < 24; start += 2) {
    const inside = rows.filter(row => row.hour >= start && row.hour < start + 2)
    if (inside.length < MIN_IN_WINDOW) continue
    const typical = median(inside.map(row => row.views))
    if (!best || typical > best.typical) best = { start, typical, posts: inside.length }
  }
  if (!best) return null
  const lift = best.typical / baseline
  if (lift < MIN_LIFT) return null
  return { time: `${String(best.start).padStart(2, '0')}:00`, lift: Math.round(lift * 10) / 10, posts: best.posts, sample: rows.length }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}
