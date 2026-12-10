import { API_BASE } from "@/lib/notion"

export type Figure = { value: number; source: string; synced_at: string }

export type SourceState = {
  source: string
  label: string
  status: "connected" | "not_connected" | "stale"
  synced_at: string | null
  last_error?: string | null
}

export type MarketingRange = "7d" | "30d"

export type MarketingData = {
  brand: { slug: string; name: string; timezone: string }
  range: MarketingRange
  from: string
  to: string
  generated_at: string
  has_data: boolean
  sources: SourceState[]
  kpis: { visits: Figure | null; page_views: Figure | null }
  daily: { date: string; visits: Figure | null; page_views: Figure | null }[]
  top_pages: { path: string; page_views: Figure }[]
  top_referrers: { referrer: string; visits: Figure }[]
}

export const RANGES: { key: MarketingRange; label: string }[] = [
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
]

export async function fetchMarketing(
  brand: string,
  range: MarketingRange
): Promise<MarketingData> {
  const qs = new URLSearchParams({ brand, range })
  const res = await fetch(`${API_BASE}/api/marketing?${qs}`, {
    credentials: "include",
  })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

export const count = (n: number) => Math.round(n).toLocaleString("en")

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
