import { API_BASE } from "@/lib/notion"

export type Figure = { value: number; source: string; synced_at: string | null }
export type Compared = Figure & { previous: number | null; change: number | null }

export type SourceState = {
  source: string
  label: string
  schedule_minutes: number
  status: "connected" | "not_connected" | "stale"
  synced_at: string | null
  last_error?: string | null
}

export type Range = { key: string; label: string; days: number; bucket: "day" | "week" }
export type Note = { id: number; date: string; text: string }

export type MarketingData = {
  brand: { slug: string; name: string; timezone: string }
  range: Range
  ranges: Range[]
  from: string
  to: string
  previous: { from: string; to: string; complete: boolean }
  generated_at: string
  has_data: boolean
  summary: string | null
  sources: { connected: number; total: number; list: SourceState[] }
  kpis: { visits: Compared | null; page_views: Compared | null; quotes: Compared }
  trend: {
    start: string
    visits: number | null
    page_views: number | null
    prev_visits: number | null
    prev_page_views: number | null
  }[]
  notes: Note[]
  groups: { slug: string; name: string; entries: Compared; page_views: Compared }[]
  top_pages: { path: string; group: string; page_views: Figure; entries: Figure }[]
  channels: {
    key: string
    label: string
    visits: Compared
    top_landing: string | null
    referrers: { host: string; visits: Figure }[]
  }[]
  funnels: {
    slug: string
    name: string
    steps: {
      position: number
      label: string
      figure: Figure | null
      rate_from_previous: number | null
      rate_from_start: number | null
    }[]
  }[]
  audience: {
    countries: { name: string; visits: Figure; share: number | null }[]
    devices: { name: string; visits: Figure; share: number | null }[]
  }
}

const url = (path: string, params: Record<string, string>) =>
  `${API_BASE}/api/marketing${path}?${new URLSearchParams(params)}`

export async function fetchMarketing(brand: string, range: string | null): Promise<MarketingData> {
  const res = await fetch(url("", range ? { brand, range } : { brand }), { credentials: "include" })
  if (!res.ok) throw new Error(String(res.status))
  return res.json()
}

export class NoteError extends Error {
  constructor(public fields: Record<string, string>) {
    super("validation")
  }
}

export async function addNote(brand: string, date: string, text: string): Promise<Note> {
  const res = await fetch(url("/notes", {}), {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ brand, date, text }),
  })
  const body = await res.json().catch(() => ({}))
  if (res.status === 400 && body.fields) throw new NoteError(body.fields)
  if (!res.ok) throw new Error(String(res.status))
  return body
}

export async function deleteNote(brand: string, id: number) {
  const res = await fetch(url("/notes", { brand, id: String(id) }), { method: "DELETE", credentials: "include" })
  if (!res.ok && res.status !== 404) throw new Error(String(res.status))
}

export const count = (n: number) => Math.round(n).toLocaleString("en")
export const percent = (r: number) => `${Math.round(r * 100)}%`

// "+12", "−3", "No change". Null when there is no complete previous period to compare with.
export function changeText(change: number | null | undefined) {
  if (change === null || change === undefined) return null
  if (change === 0) return "No change"
  return `${change > 0 ? "+" : "−"}${count(Math.abs(change))}`
}

// "14:07" today, "8 Dec, 14:07" otherwise, in the brand's time zone.
export function syncTime(iso: string, timeZone: string, now = new Date()) {
  const at = new Date(iso)
  const day = (d: Date) => d.toLocaleDateString("en-CA", { timeZone })
  const time = at.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })
  if (day(at) === day(now)) return time
  const date = at.toLocaleDateString("en-GB", { timeZone, day: "numeric", month: "short" })
  return `${date}, ${time}`
}

export const dayLabel = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", day: "numeric", month: "short" })
