"use client"

import { useEffect, useState } from "react"
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts"

import { Badge } from "@/components/ui/badge"
import { Card, CardAction, CardContent, CardHeader } from "@/components/ui/card"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { Skeleton } from "@/components/ui/skeleton"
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
  count,
  dayLabel,
  fetchMarketing,
  RANGES,
  syncTime,
  type Figure,
  type MarketingData,
  type MarketingRange,
  type SourceState,
} from "@/lib/marketing"

// Brand Gømma. Other brands are rows in the marketing database and only need this slug.
const BRAND = "gomma"

const trendConfig = {
  visits: { label: "Visits", color: "var(--chart-1)" },
  page_views: { label: "Page views", color: "var(--chart-3)" },
} satisfies ChartConfig

const STATUS: Record<SourceState["status"], { label: string; variant: "success" | "neutral" | "warning" }> = {
  connected: { label: "Connected", variant: "success" },
  not_connected: { label: "Not connected", variant: "neutral" },
  stale: { label: "Stale", variant: "warning" },
}

export function MarketingView() {
  const [range, setRange] = useState<MarketingRange>("7d")
  const [result, setResult] = useState<{ range: MarketingRange; data?: MarketingData; error?: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchMarketing(BRAND, range)
      .then((data) => !cancelled && setResult({ range, data }))
      .catch(() => !cancelled && setResult({ range, error: true }))
    return () => {
      cancelled = true
    }
  }, [range])

  const action = (
    <div role="group" aria-label="Range" className="flex gap-1 rounded-full bg-secondary p-1">
      {RANGES.map((r) => (
        <button
          key={r.key}
          type="button"
          onClick={() => setRange(r.key)}
          aria-pressed={range === r.key}
          className="h-8 rounded-full px-3 font-bold outline-none transition-colors hover:bg-tinted focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
        >
          {r.label}
        </button>
      ))}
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
  const labels = Object.fromEntries(data.sources.map((s) => [s.source, s.label]))
  const origin = (f: Figure | null | undefined) =>
    f ? `${labels[f.source] ?? f.source}, synced ${syncTime(f.synced_at, tz)}` : undefined
  const failing = data.sources.filter((s) => s.status === "stale" && s.last_error)
  const chart = data.daily.map((d) => ({
    day: dayLabel(d.date),
    visits: d.visits?.value ?? null,
    page_views: d.page_views?.value ?? null,
  }))
  const chartOrigin = origin(data.daily.findLast((d) => d.page_views)?.page_views)
  const pagesOrigin = origin(data.top_pages[0]?.page_views)
  const referrersOrigin = origin(data.top_referrers[0]?.visits)

  return (
    <Shell action={action}>
      <div className="flex flex-col gap-2">
        <ul aria-label="Sources" className="flex flex-wrap gap-2 px-2">
          {data.sources.map((s) => (
            <li key={s.source}>
              <Badge
                variant={STATUS[s.status].variant}
                className="h-8 gap-2 rounded-full px-3 text-sm"
                title={s.synced_at ? `Last sync ${syncTime(s.synced_at, tz)}` : undefined}
              >
                <span>{s.label}</span>
                <span className="font-normal">{STATUS[s.status].label}</span>
              </Badge>
            </li>
          ))}
        </ul>
        {failing.map((s) => (
          <p key={s.source} role="alert" data-pair="warning" className="rounded-lg bg-(--surface) px-4 py-3 text-(--ink)">
            {s.label} last sync failed: {s.last_error}
          </p>
        ))}

        <div className="grid grid-cols-2 gap-2">
          <Kpi label="Visits" figure={data.kpis.visits} origin={origin(data.kpis.visits)} />
          <Kpi label="Page views" figure={data.kpis.page_views} origin={origin(data.kpis.page_views)} />
        </div>

        <Card>
          <CardHeader>
            <SectionLabel>Daily</SectionLabel>
            {chartOrigin && <CardAction className="text-xs text-ink-soft">{chartOrigin}</CardAction>}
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
                  <ChartLegend content={<ChartLegendContent />} />
                  <Line dataKey="page_views" stroke="var(--color-page_views)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                  <Line dataKey="visits" stroke="var(--color-visits)" strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />
                </LineChart>
              </ChartContainer>
            ) : (
              <NoData className="h-56" />
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          <Ranking
            title="Top pages"
            origin={pagesOrigin}
            column="Views"
            rows={data.top_pages.map((r) => ({ name: r.path, value: r.page_views.value }))}
          />
          <Ranking
            title="Top referrers"
            origin={referrersOrigin}
            column="Visits"
            rows={data.top_referrers.map((r) => ({
              name: r.referrer === "(direct)" ? "Direct" : r.referrer,
              value: r.visits.value,
            }))}
          />
        </div>
      </div>
    </Shell>
  )
}

function Kpi({ label, figure, origin }: { label: string; figure: Figure | null; origin?: string }) {
  return figure ? (
    <Metric label={label} value={count(figure.value)} hint={origin ?? ""} />
  ) : (
    <Metric label={label} value="No data" hint=" " tone="muted" />
  )
}

function Ranking({
  title,
  origin,
  column,
  rows,
}: {
  title: string
  origin?: string
  column: string
  rows: { name: string; value: number }[]
}) {
  return (
    <Card>
      <CardHeader>
        <SectionLabel>{title}</SectionLabel>
        {origin && <CardAction className="text-xs text-ink-soft">{origin}</CardAction>}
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
