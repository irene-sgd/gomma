"use client"

import { useEffect, useState } from "react"
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TintSurface } from "@/components/ui/tint-surface"
import { Metric, SectionLabel } from "@/components/dashboard/primitives"
import {
  addNote,
  changeText,
  count,
  dayLabel,
  deleteNote,
  fetchMarketing,
  NoteError,
  percent,
  syncTime,
  type Compared,
  type Figure,
  type MarketingData,
  type SourceState,
} from "@/lib/marketing"

// Brand Gømma. Other brands are rows in the marketing database and only need this slug.
const BRAND = "gomma"

const trendConfig = {
  visits: { label: "Visits", color: "var(--chart-1)" },
  page_views: { label: "Page views", color: "var(--chart-3)" },
  prev_visits: { label: "Visits, period before", color: "var(--chart-1)" },
  prev_page_views: { label: "Page views, period before", color: "var(--chart-3)" },
} satisfies ChartConfig

const STATUS: Record<SourceState["status"], string> = {
  connected: "Connected",
  not_connected: "Not connected",
  stale: "Stale",
}

export function MarketingView() {
  const [range, setRange] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: MarketingData; error?: boolean } | null>(null)
  const key = `${range}:${reload}`

  useEffect(() => {
    let cancelled = false
    fetchMarketing(BRAND, range)
      .then((data) => !cancelled && setResult({ key, data }))
      .catch(() => !cancelled && setResult({ key, error: true }))
    return () => {
      cancelled = true
    }
  }, [range, key])

  // Keep the last report on screen while a note change reloads it.
  const data = result?.data && (result.key === key || result.key.startsWith(`${range}:`)) ? result.data : undefined
  const ranges = data?.ranges ?? result?.data?.ranges ?? []
  const active = range ?? data?.range.key
  const action = ranges.length ? (
    <div role="group" aria-label="Range" className="flex gap-1 rounded-full bg-secondary p-1">
      {ranges.map((r) => (
        <button
          key={r.key}
          type="button"
          onClick={() => setRange(r.key)}
          aria-pressed={active === r.key}
          className="h-8 rounded-full px-3 font-bold outline-none transition-colors hover:bg-tinted focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {r.label}
        </button>
      ))}
    </div>
  ) : null

  if (result?.error && result.key === key) {
    return (
      <Shell action={action}>
        <p className="px-2 text-ink-soft">Marketing data is unavailable. Try again later.</p>
      </Shell>
    )
  }
  if (!data) {
    return (
      <Shell action={action}>
        <div className="flex flex-col gap-2" aria-busy>
          <Skeleton className="h-20 w-full" />
          <div className="grid grid-cols-3 gap-2">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </Shell>
    )
  }

  return (
    <Shell action={action}>
      <Report data={data} onNotesChanged={() => setReload((n) => n + 1)} />
    </Shell>
  )
}

function Report({ data, onNotesChanged }: { data: MarketingData; onNotesChanged: () => void }) {
  const tz = data.brand.timezone
  const labels = Object.fromEntries(data.sources.list.map((s) => [s.source, s.label]))
  const origin = (f: Figure | null | undefined) =>
    f ? (f.synced_at ? `${labels[f.source] ?? f.source}, ${syncTime(f.synced_at, tz)}` : labels[f.source] ?? f.source) : undefined
  const failing = data.sources.list.filter((s) => s.status === "stale" && s.last_error)
  const webOrigin = origin(data.kpis.visits ?? data.kpis.page_views)
  const funnel = data.funnels[0]

  return (
    <div className="flex flex-col gap-2">
      <Sources data={data} />
      {failing.map((s) => (
        <p key={s.source} role="alert" data-pair="warning" className="rounded-lg bg-(--surface) px-4 py-3 text-(--ink)">
          {s.label} last sync failed: {s.last_error}
        </p>
      ))}

      {data.summary && (
        <TintSurface pair="indigo" className="px-6 py-5 text-(--ink)">
          <p className="max-w-3xl text-lg font-bold">{data.summary}</p>
        </TintSurface>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Kpi label="Visits" figure={data.kpis.visits} origin={origin(data.kpis.visits)} />
        <Kpi label="Page views" figure={data.kpis.page_views} origin={origin(data.kpis.page_views)} />
        <Kpi label="Quotes sent" figure={data.kpis.quotes} origin={origin(data.kpis.quotes)} />
      </div>

      <Trend data={data} origin={webOrigin} onNotesChanged={onNotesChanged} />

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        <Section title="Projects" origin={origin(data.groups[0]?.page_views)}>
          <Rows
            columns={["Entries", "Page views"]}
            rows={data.groups.map((g) => ({ key: g.slug, name: g.name, values: [g.entries, g.page_views] }))}
          />
        </Section>

        {funnel && (
          <Section title={funnel.name} origin={webOrigin}>
            <ol className="flex flex-col gap-3">
              {funnel.steps.map((s) => (
                <li key={s.position} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between gap-4">
                    <span>{s.label}</span>
                    <span className="font-bold">{s.figure ? count(s.figure.value) : "No data"}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-(--pair-raised-surface)">
                    <div
                      className="h-full rounded-full bg-(--chart-1)"
                      style={{ width: `${Math.min(100, (s.position === 1 ? 1 : s.rate_from_start ?? 0) * 100)}%` }}
                    />
                  </div>
                  {s.rate_from_previous !== null && (
                    <span className="text-xs text-ink-soft">{percent(s.rate_from_previous)} of the step before</span>
                  )}
                </li>
              ))}
            </ol>
          </Section>
        )}

        <Section title="Channels" origin={origin(data.channels[0]?.visits)}>
          {data.channels.length ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead />
                  <TableHead className="text-right">Visits</TableHead>
                  <TableHead>Landed on</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.channels.map((c) => (
                  <TableRow key={c.key}>
                    <TableCell>
                      <span className="font-bold">{c.label}</span>
                      {c.referrers.length > 0 && (
                        <span className="block truncate text-xs text-ink-soft">
                          {c.referrers.map((r) => r.host).join(", ")}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Value figure={c.visits} />
                    </TableCell>
                    <TableCell className="text-ink-soft">{c.top_landing}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <NoData className="h-24" />
          )}
        </Section>

        <Section title="Top pages" origin={origin(data.top_pages[0]?.page_views)}>
          <Rows
            columns={["Entries", "Page views"]}
            rows={data.top_pages.map((p) => ({ key: p.path, name: p.path, detail: p.group, values: [p.entries, p.page_views] }))}
          />
        </Section>

        <Section title="Audience" origin={origin(data.audience.countries[0]?.visits)} wide>
          {data.audience.countries.length || data.audience.devices.length ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <Shares title="Countries" rows={data.audience.countries} />
              <Shares title="Devices" rows={data.audience.devices} />
            </div>
          ) : (
            <NoData className="h-24" />
          )}
        </Section>
      </div>
    </div>
  )
}

function Sources({ data }: { data: MarketingData }) {
  const [open, setOpen] = useState(false)
  const tz = data.brand.timezone
  return (
    <div className="flex flex-col gap-2 px-2">
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        aria-expanded={open}
        aria-controls="marketing-sources"
        onClick={() => setOpen((o) => !o)}
      >
        {data.sources.connected} of {data.sources.total} sources connected
      </Button>
      {open && (
        <ul id="marketing-sources" className="flex flex-col gap-1 text-sm">
          {data.sources.list.map((s) => (
            <li key={s.source} className="flex justify-between gap-4 sm:max-w-md">
              <span>{s.label}</span>
              <span className={s.status === "connected" ? "" : "text-ink-soft"}>
                {STATUS[s.status]}
                {s.synced_at && s.status !== "not_connected" ? `, ${syncTime(s.synced_at, tz)}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Trend({ data, origin, onNotesChanged }: { data: MarketingData; origin?: string; onNotesChanged: () => void }) {
  const weekly = data.range.bucket === "week"
  const chart = data.trend.map((b) => ({ ...b, label: weekly ? `Week of ${dayLabel(b.start)}` : dayLabel(b.start) }))
  // A note sits on the bucket that holds its date.
  const marks = data.notes.map((n) => ({
    ...n,
    label: chart.findLast((b) => b.start <= n.date)?.label,
  }))
  const showPrev = data.previous.complete
  return (
    <Card>
      <CardHeader>
        <SectionLabel>{weekly ? "Weekly" : "Daily"}</SectionLabel>
        {origin && <CardAction className="text-xs text-ink-soft">{origin}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data.has_data ? (
          <ChartContainer config={trendConfig} className="aspect-auto h-56 w-full">
            <LineChart data={chart} margin={{ left: 4, right: 4, top: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--tinted)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
              <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    formatter={(value, name) => (
                      <span className="flex w-full items-center justify-between gap-4">
                        <span className="text-ink-soft">{trendConfig[name as keyof typeof trendConfig]?.label ?? name}</span>
                        <span className="font-bold">{count(Number(value))}</span>
                      </span>
                    )}
                  />
                }
              />
              {marks.map((m) => m.label && <ReferenceLine key={m.id} x={m.label} stroke="var(--ink-soft)" strokeDasharray="2 4" />)}
              {showPrev && (
                <Line dataKey="prev_page_views" stroke="var(--color-page_views)" strokeOpacity={0.35} strokeDasharray="4 4" strokeWidth={2} dot={false} isAnimationActive={false} />
              )}
              {showPrev && (
                <Line dataKey="prev_visits" stroke="var(--color-visits)" strokeOpacity={0.35} strokeDasharray="4 4" strokeWidth={2} dot={false} isAnimationActive={false} />
              )}
              <Line dataKey="page_views" stroke="var(--color-page_views)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
              <Line dataKey="visits" stroke="var(--color-visits)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
        ) : (
          <NoData className="h-56" />
        )}
        <ul aria-label="Legend" className="flex flex-wrap gap-4 text-xs text-ink-soft">
          <LegendItem color="var(--chart-1)" label="Visits" />
          <LegendItem color="var(--chart-3)" label="Page views" />
          {showPrev && <LegendItem color="var(--ink-soft)" label="Period before" dashed />}
        </ul>
        <Notes data={data} onChanged={onNotesChanged} />
      </CardContent>
    </Card>
  )
}

function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <li className="flex items-center gap-2">
      <span className="h-0.5 w-4" style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 3px, transparent 3px 6px)` : color }} />
      {label}
    </li>
  )
}

function Notes({ data, onChanged }: { data: MarketingData; onChanged: () => void }) {
  const [date, setDate] = useState(data.to)
  const [text, setText] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErrors({})
    try {
      await addNote(data.brand.slug, date, text)
      setText("")
      onChanged()
    } catch (err) {
      setErrors(err instanceof NoteError ? err.fields : { form: "The note was not saved. Try again." })
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: number) {
    try {
      await deleteNote(data.brand.slug, id)
      onChanged()
    } catch {
      setErrors({ form: "The note was not deleted. Try again." })
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <SectionLabel>Notes</SectionLabel>
      {data.notes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {data.notes.map((n) => (
            <li key={n.id} className="flex items-center gap-3">
              <span className="w-14 shrink-0 text-ink-soft">{dayLabel(n.date)}</span>
              <span className="min-w-0 flex-1">{n.text}</span>
              <Button variant="ghost" size="icon-sm" aria-label={`Delete note from ${dayLabel(n.date)}`} onClick={() => remove(n.id)}>
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row" noValidate>
        <Input
          type="date"
          aria-label="Date"
          value={date}
          min={data.from}
          max={data.to}
          onChange={(e) => setDate(e.target.value)}
          aria-invalid={!!errors.date}
          className="sm:w-44"
        />
        <Input
          aria-label="Note"
          placeholder="Posted Rodex on LinkedIn"
          value={text}
          maxLength={280}
          onChange={(e) => setText(e.target.value)}
          aria-invalid={!!errors.text}
        />
        <Button type="submit" disabled={busy || !text.trim()}>
          Add
        </Button>
      </form>
      {Object.values(errors).map((m) => (
        <p key={m} role="alert" className="text-sm text-destructive">
          {m}
        </p>
      ))}
    </div>
  )
}

function Kpi({ label, figure, origin }: { label: string; figure: Compared | null; origin?: string }) {
  if (!figure) return <Metric label={label} value="No data" hint=" " tone="muted" />
  const change = changeText(figure.change)
  return (
    <Metric
      label={label}
      value={
        <span className="flex items-baseline gap-2">
          {count(figure.value)}
          {change && <span className="text-sm font-normal text-ink-soft">{change} on the period before</span>}
        </span>
      }
      hint={origin ?? ""}
    />
  )
}

function Value({ figure }: { figure: Compared }) {
  const change = changeText(figure.change)
  return (
    <span className="flex flex-col items-end">
      <span className="font-bold">{count(figure.value)}</span>
      {change && <span className="text-xs text-ink-soft">{change}</span>}
    </span>
  )
}

function Rows({
  columns,
  rows,
}: {
  columns: string[]
  rows: { key: string; name: string; detail?: string; values: (Figure | Compared)[] }[]
}) {
  if (!rows.length) return <NoData className="h-24" />
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead />
          {columns.map((c) => (
            <TableHead key={c} className="text-right">
              {c}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key}>
            <TableCell className="max-w-0" title={r.name}>
              <span className="block truncate">{r.name}</span>
              {r.detail && <span className="block truncate text-xs text-ink-soft">{r.detail}</span>}
            </TableCell>
            {r.values.map((v, i) => (
              <TableCell key={i} className="w-24 text-right">
                {"change" in v ? <Value figure={v} /> : <span className="font-bold">{count(v.value)}</span>}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function Shares({ title, rows }: { title: string; rows: { name: string; visits: Figure; share: number | null }[] }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-ink-soft">{title}</span>
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r.name} className="flex flex-col gap-1">
            <div className="flex justify-between gap-4">
              <span className="capitalize">{r.name}</span>
              <span className="font-bold">{r.share === null ? count(r.visits.value) : percent(r.share)}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-(--pair-raised-surface)">
              <div className="h-full rounded-full bg-(--chart-1)" style={{ width: `${(r.share ?? 0) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Section({ title, origin, wide, children }: { title: string; origin?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <Card className={wide ? "lg:col-span-2" : undefined}>
      <CardHeader>
        <SectionLabel>{title}</SectionLabel>
        {origin && <CardAction className="text-xs text-ink-soft">{origin}</CardAction>}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

function NoData({ className }: { className?: string }) {
  return <div className={`flex items-center justify-center text-ink-soft ${className ?? ""}`}>No data</div>
}

function Shell({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 pt-2">
        <h1 className="text-2xl font-bold">Marketing</h1>
        {action}
      </div>
      {children}
    </div>
  )
}
