"use client"

import { useEffect, useState } from "react"
import { Menu } from "@base-ui/react/menu"
import { ArrowDownRight, ArrowUpRight } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
import { TintSurface } from "@/components/ui/tint-surface"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Metric, SectionLabel } from "@/components/dashboard/primitives"
import {
  changeShare,
  count,
  dayLabel,
  fetchMarketing,
  sendVerdict,
  syncTime,
  type Compared,
  type Signal,
  type Verdict,
  type MarketingData,
} from "@/lib/marketing"

// Brand Gømma. Other brands are rows in the marketing database and only need this slug.
const BRAND = "gomma"

const trendConfig = {
  visits: { label: "Visits", color: "var(--chart-1)" },
  page_views: { label: "Page views", color: "var(--chart-3)" },
  prev_visits: { label: "Visits, period before", color: "var(--chart-1)" },
  prev_page_views: { label: "Page views, period before", color: "var(--chart-3)" },
} satisfies ChartConfig

export function MarketingView() {
  // null asks the API for its first configured range.
  const [range, setRange] = useState<string | null>(null)
  const [result, setResult] = useState<{ range: string | null; data?: MarketingData; error?: boolean } | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    fetchMarketing(BRAND, range)
      .then((data) => !cancelled && setResult({ range, data }))
      .catch(() => !cancelled && setResult({ range, error: true }))
    return () => {
      cancelled = true
    }
  }, [range, reload])

  const ranges = result?.data?.ranges ?? []
  const active = range ?? result?.data?.range.key
  const links = result?.data?.sources.flatMap((s) => (s.link ? [s.link] : [])) ?? []
  const action = ranges.length > 0 && (
    <div className="flex items-center gap-2">
    {/* Each source's own dashboard, out of sight until asked for: one icon, its menu lists them. */}
    {links.length > 0 && (
      <Menu.Root>
        <Menu.Trigger
          aria-label="Source dashboards"
          className={buttonVariants({ variant: "secondary", size: "icon" })}
        >
          <ArrowUpRight aria-hidden />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={8} className="z-50">
            {/* Floats above the page, so it is its own surface. */}
            <Menu.Popup data-pair="raised" className="flex min-w-48 flex-col rounded-lg bg-(--surface) p-1 text-(--ink) outline-none">
              {links.map((l) => (
                <Menu.LinkItem
                  key={l.url}
                  href={l.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-9 items-center rounded-full px-3 font-bold outline-none data-highlighted:bg-(--pair-press-surface)"
                >
                  {l.label}
                  <span className="sr-only"> (opens in a new tab)</span>
                </Menu.LinkItem>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    )}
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
    </div>
  )

  if (result?.error && result.range === range) {
    return (
      <Shell action={action}>
        <p className="px-2 text-ink-soft">Marketing data is unavailable. Try again later.</p>
      </Shell>
    )
  }
  const data = result?.range === range ? result.data : undefined
  if (!data) {
    return (
      <Shell action={action}>
        <div className="flex flex-col gap-2" aria-busy>
          <Skeleton className="h-8 w-full rounded-full" />
          <Skeleton className="h-28 w-full" />
          <div className="grid grid-cols-2 gap-2">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
          <Skeleton className="h-64 w-full" />
        </div>
      </Shell>
    )
  }

  const tz = data.brand.timezone
  const failing = data.sources.filter((s) => s.status === "stale" && s.last_error)
  const showPrev = data.previous.complete
  const chart = data.daily.map((d) => ({
    day: dayLabel(d.date),
    visits: d.visits?.value ?? null,
    page_views: d.page_views?.value ?? null,
    prev_visits: d.prev_visits,
    prev_page_views: d.prev_page_views,
  }))

  return (
    <Shell action={action}>
      <div className="flex flex-col gap-2">
        {failing.map((s) => (
          <p key={s.source} role="alert" data-pair="warning" className="rounded-lg bg-(--surface) px-4 py-3 text-(--ink)">
            {s.label} last sync failed: {s.last_error}
          </p>
        ))}
        {data.signals_error && (
          <p role="alert" data-pair="warning" className="rounded-lg bg-(--surface) px-4 py-3 text-(--ink)">
            Signals were not updated: {data.signals_error}
          </p>
        )}
        {data.summary_error && (
          <p role="alert" data-pair="warning" className="rounded-lg bg-(--surface) px-4 py-3 text-(--ink)">
            The AI summary was not updated: {data.summary_error}
          </p>
        )}

        {data.summary && (
          <TintSurface pair="indigo" className="gap-3 px-6 py-5 text-(--ink)">
            <p className="text-xs font-bold tracking-widest uppercase">AI summary</p>
            <div className="flex max-w-3xl flex-col gap-2 text-base">
              {data.summary.text.split(/\n+/).filter((l) => l.trim()).map((para, i) => (
                <p key={i}>{para.trim()}</p>
              ))}
            </div>
          </TintSurface>
        )}

        {data.signals.length > 0 && (
          <Signals signals={data.signals} timeZone={tz} onDecided={() => setReload((n) => n + 1)} />
        )}

        {/* Page views stay on the chart only: the home page's preview iframes count as views. */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Kpi label="Visits" figure={data.kpis.visits} />
          <Kpi label="Quote requests" figure={data.kpis.quote_requests} />
          <Kpi label="Mentions" figure={data.kpis.mentions} />
        </div>

        <Card>
          <CardHeader>
            <SectionLabel>Daily</SectionLabel>
          </CardHeader>
          <CardContent>
            {data.has_data ? (
              <ChartContainer config={trendConfig} className="aspect-auto h-56 w-full">
                <LineChart data={chart} margin={{ left: 4, right: 4 }}>
                  <CartesianGrid vertical={false} stroke="var(--tinted)" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
                  <YAxis tickLine={false} axisLine={false} width={40} allowDecimals={false} />
                  <ChartTooltip
                    content={
                      <ChartTooltipContent
                        formatter={(value, name) => (
                          <span className="flex w-full items-center justify-between gap-4">
                            <span className="text-ink-soft">
                              {trendConfig[name as keyof typeof trendConfig]?.label ?? name}
                            </span>
                            <span className="font-bold">{count(Number(value))}</span>
                          </span>
                        )}
                      />
                    }
                  />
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
            {data.has_data && (
              <ul aria-label="Legend" className="mt-4 flex flex-wrap gap-4 text-xs text-ink-soft">
                <LegendItem color="var(--chart-1)" label="Visits" />
                <LegendItem color="var(--chart-3)" label="Page views" />
                {showPrev && <LegendItem color="var(--ink-soft)" label="Period before" dashed />}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          <Ranking
            title="Top pages"
            column="Views"
            rows={data.top_pages.map((r) => ({ name: r.path, value: r.page_views.value }))}
          />
          <Ranking
            title="Top referrers"
            column="Visits"
            rows={data.top_referrers.map((r) => ({
              name: r.referrer === "(direct)" ? "Direct" : r.referrer,
              value: r.visits.value,
            }))}
          />
          {data.top_searches.length > 0 && (
            <Ranking
              title="Top searches"
              column="Impressions"
              rows={data.top_searches.map((r) => ({ name: r.query, value: r.impressions.value }))}
            />
          )}
        </div>
      </div>
    </Shell>
  )
}

const OUTCOME = { up: "Rose", down: "Fell", flat: "No change" } as const

function Signals({ signals, timeZone, onDecided }: { signals: Signal[]; timeZone: string; onDecided: () => void }) {
  const [busy, setBusy] = useState<number | null>(null)
  const [failed, setFailed] = useState<number | null>(null)
  const decide = (id: number, verdict: Verdict) => {
    setBusy(id)
    setFailed(null)
    sendVerdict(BRAND, id, verdict)
      .then(onDecided)
      .catch(() => setFailed(id))
      .finally(() => setBusy(null))
  }
  return (
    <Card>
      <CardHeader>
        <SectionLabel>Signals</SectionLabel>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col gap-6">
          {signals.map((s) => (
            <li key={s.id} className="flex flex-col gap-1">
              <p className="font-bold">
                {s.label}
                {typeof s.facts.url === "string" ? (
                  <>
                    {", "}
                    <a href={s.facts.url} target="_blank" rel="noopener noreferrer" className="font-normal text-link underline-offset-4 hover:underline">
                      {typeof s.facts.title === "string" && s.facts.title ? s.facts.title : new URL(s.facts.url).hostname}
                    </a>
                  </>
                ) : (
                  s.subject && <span className="font-normal text-ink-soft">, {s.subject}</span>
                )}
              </p>
              {s.explanation && <p>{s.explanation}</p>}
              {s.action && <p className="font-bold">Next: <span className="font-normal">{s.action}</span></p>}
              {s.status === "open" ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => decide(s.id, "done")}
                    className={buttonVariants({ size: "sm" })}
                  >
                    Done
                  </button>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() => decide(s.id, "not_useful")}
                    className={buttonVariants({ variant: "secondary", size: "sm" })}
                  >
                    Not useful
                  </button>
                  {failed === s.id && (
                    <p role="alert" className="text-sm text-ink-soft">Not saved. Try again.</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-ink-soft">
                  Done {s.decided_at ? syncTime(s.decided_at, timeZone) : ""}
                  {s.outcome && s.outcome_facts
                    ? `. ${OUTCOME[s.outcome]}: ${count(s.outcome_facts.before.value)} before, ${count(s.outcome_facts.after.value)} after`
                    : ", checking the effect"}
                </p>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

// The change is a small badge beside the figure, so the eye lands on the figure. No change shows
// nothing there; the hint already says what it was.
function Kpi({ label, figure }: { label: string; figure: Compared | null }) {
  if (!figure) return <Metric label={label} value="No data" hint="" tone="muted" />
  const share = changeShare(figure.value, figure.previous)
  // The figure before shows only on demand: hovering the badge, or read out with it.
  const was = figure.previous === null ? undefined : `Was ${count(figure.previous)}`
  return (
    <Metric
      label={label}
      value={
        <span className="flex flex-wrap items-center gap-2">
          {/* Large figures: tabular digits and slightly tight tracking, so numbers line up across tiles. */}
          <span className="tabular-nums tracking-[-0.02em]">{count(figure.value)}</span>
          {share && share.direction !== "flat" && (
            <Badge variant={share.direction === "up" ? "success" : "neutral"} title={was}>
              {share.direction === "up" ? <ArrowUpRight aria-hidden /> : <ArrowDownRight aria-hidden />}
              <span className="sr-only">{share.direction === "up" ? "Up" : "Down"}</span>
              {share.text}
              {was && <span className="sr-only">, {was.toLowerCase()}</span>}
            </Badge>
          )}
        </span>
      }
      hint=""
    />
  )
}

function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <li className="flex items-center gap-2">
      <span
        aria-hidden
        className="h-0.5 w-4"
        style={{ background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 3px, transparent 3px 6px)` : color }}
      />
      {label}
    </li>
  )
}

function Ranking({
  title,
  column,
  rows,
}: {
  title: string
  column: string
  rows: { name: string; value: number }[]
}) {
  return (
    <Card>
      <CardHeader>
        <SectionLabel>{title}</SectionLabel>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead />
                <TableHead className="text-right">{column}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.name}>
                  <TableCell className="max-w-0 truncate" title={r.name}>
                    {r.name}
                  </TableCell>
                  <TableCell className="w-24 text-right font-bold">{count(r.value)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <NoData className="h-24" />
        )}
      </CardContent>
    </Card>
  )
}

function NoData({ className }: { className?: string }) {
  return <div className={`flex items-center justify-center text-ink-soft ${className ?? ""}`}>No data</div>
}

function Shell({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 px-2 pt-2">
        <h1 className="text-2xl font-bold">Marketing</h1>
        {action}
      </div>
      {children}
    </div>
  )
}
