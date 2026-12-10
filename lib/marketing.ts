import { API_BASE } from "@/lib/notion"

export type Figure = { value: number; source: string; synced_at: string }
export type Compared = Figure & { previous: number | null; change: number | null }

export type SourceState = {
  source: string
  label: string
  status: "connected" | "not_connected" | "stale"
  synced_at: string | null
  last_error?: string | null
  link: { label: string; url: string } | null
}

export type Signal = {
  id: number
  rule: string
  label: string
  subject: string | null
  detected_on: string
  facts: Record<string, unknown>
  status: "open" | "done"
  explanation: string | null
  action: string | null
  decided_at: string | null
  outcome: "up" | "down" | "flat" | null
  outcome_facts: { before: { value: number }; after: { value: number } } | null
}

export type Verdict = "done" | "not_useful"

export type Range = { key: string; label: string; days: number }

export type MarketingData = {
  brand: { slug: string; name: string; timezone: string }
  range: Range
  ranges: Range[]
  from: string
  to: string
  previous: { from: string; to: string; complete: boolean }
  generated_at: string
  has_data: boolean
  sources: SourceState[]
  summary: { text: string; generated_at: string; data_to: string; model: string } | null
  summary_error: string | null
  signals: Signal[]
  signals_error: string | null
  kpis: { visits: Compared | null; page_views: Compared | null; quote_requests: Compared | null; mentions: Compared | null }
  daily: {
    date: string
    visits: Figure | null
    page_views: Figure | null
    prev_visits: number | null
    prev_page_views: number | null
  }[]
  top_pages: { path: string; page_views: Figure }[]
  top_referrers: { referrer: string; visits: Figure }[]
}

export async function fetchMarketing(
  brand: string,
  range: string | null
): Promise<MarketingData> {
  const qs = new URLSearchParams(range ? { brand, range } : { brand })
  const res = await fetch(`${API_BASE}/api/marketing?${qs}`, {
    credentials: "include",
  })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

export async function sendVerdict(brand: string, id: number, verdict: Verdict) {
  const res = await fetch(`${API_BASE}/api/marketing/signals?${new URLSearchParams({ brand })}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, verdict }),
  })
  if (!res.ok) throw new Error(String(res.status))
}

export const count = (n: number) => Math.round(n).toLocaleString("en")

// Change against the period before as a percentage. Null when the period before is not stored.
// Against zero a percentage means nothing, so a rise from zero is "New".
export function changeShare(value: number, previous: number | null | undefined) {
  if (previous === null || previous === undefined) return null
  if (value === previous) return { direction: "flat" as const, text: "No change" }
  if (previous === 0) return { direction: "up" as const, text: "New" }
  const pct = Math.round(((value - previous) / previous) * 100)
  return { direction: value > previous ? ("up" as const) : ("down" as const), text: `${count(Math.abs(pct))}%` }
}

// "+12", "−3", "No change". Null when the period before is not stored.
export function changeText(change: number | null | undefined) {
  if (change === null || change === undefined) return null
  if (change === 0) return "No change"
  return `${change > 0 ? "+" : "\u2212"}${count(Math.abs(change))}`
}

// "14:07" today, "8 Dec, 14:07" otherwise, in the brand's time zone.
export function syncTime(iso: string, timeZone: string, now = new Date()) {
  const at = new Date(iso)
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone })
  const time = at.toLocaleTimeString("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  })
  if (day(at) === day(now)) return time
  const date = at.toLocaleDateString("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
  })
  return `${date}, ${time}`
}

export const dayLabel = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
  })
