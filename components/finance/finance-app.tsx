"use client"

import { useEffect, useState } from "react"
import { ChevronDownIcon, RefreshCwIcon, SparklesIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { CashChart, FlowChart, MarginChart, SpendPie } from "@/components/finance/finance-charts"
import {
  fetchFinance,
  fetchReports,
  healthOf,
  improvements,
  line,
  margin,
  money,
  monthName,
  pct,
  periodOf,
  PERIODS,
  pnl,
  saveReport,
  signedMoney,
  spendOf,
  totalsOf,
  type FinanceData,
  type FinanceMonth,
  type Period,
  type StoredReport,
} from "@/lib/finance"
import { cn } from "cn"

const short = (n: number) => {
  const v = Math.abs(n)
  const body =
    v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 10_000 ? `${Math.round(v / 1000)}K` : v >= 1000 ? `${(v / 1000).toFixed(1)}K` : `${Math.round(v)}`
  return `${n < 0 ? "−" : ""}฿${body}`
}

export function FinanceView() {
  const [data, setData] = useState<FinanceData | null>(null)
  const [error, setError] = useState(false)
  const [reports, setReports] = useState<Record<string, StoredReport>>({})
  const [storage, setStorage] = useState(true)
  const [archive, setArchive] = useState(false)
  const [period, setPeriod] = useState<Period>("quarter")

  useEffect(() => {
    fetchReports().then((list) => {
      if (list === null) setStorage(false)
      else setReports(Object.fromEntries(list.map((r) => [r.month, r])))
    })
  }, [])

  useEffect(() => {
    fetchFinance()
      .then(setData)
      .catch(() => setError(true))
  }, [])

  if (error) {
    return (
      <Shell>
        <p className="text-muted-foreground">Unavailable</p>
      </Shell>
    )
  }
  if (!data) {
    return (
      <Shell>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </Shell>
    )
  }

  // One period drives everything below the summary report. Actuals only.
  const history = data.history ?? []
  const months = periodOf(history, period)
  const total = totalsOf(months)
  const cash = history.at(-1)?.closingCash ?? 0
  const health = healthOf(months, cash)
  const spend = spendOf(months)
  const n = Math.max(months.length, 1)
  const opMargin = margin(total.operating, total.revenue)
  const netMargin = margin(total.net, total.revenue)
  const share = (v: number) => pct(margin(v, total.revenue))
  const perMonth = (v: number) => (n > 1 ? `${money(v / n)} a month` : " ")
  const inPeriod = new Set(months.map((m) => m.month))
  const covered = data.months.filter((m) => inPeriod.has(m.month))
  const revActual = covered.reduce((t, m) => t + (line(m, "Revenue")?.actual ?? 0), 0)
  const revPlan = covered.reduce((t, m) => t + (line(m, "Revenue")?.forecast ?? 0), 0)
  const revRatio = revPlan > 0 ? revActual / revPlan : null
  const recent = data.transactions.filter((t) => inPeriod.has(t.date.slice(0, 7)))
  // Each business over the chosen period, from the ledger's business tag.
  const portfolio = (data.portfolio ?? []).map((b) => {
    const inside = Object.entries(b.months).filter(([m]) => inPeriod.has(m)).map(([, v]) => v)
    return {
      ...b,
      revenue: inside.reduce((t, v) => t + v.revenue, 0),
      expense: inside.reduce((t, v) => t + v.expense, 0),
    }
  })
  const point = (v: number | null) => (v === null ? null : Math.round(v * 1000) / 10)
  const series = months.map((m) => {
    const t = totalsOf([m])
    return { m, t, label: monthName(m.month) }
  })

  return (
    <Shell
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div role="group" aria-label="Period" className="flex gap-1 rounded-full bg-secondary p-1">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                aria-pressed={period === p.key}
                className="h-8 rounded-full px-3 font-bold outline-none transition-colors hover:bg-tinted focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              >
                {p.label}
              </button>
            ))}
          </div>
          {Object.keys(reports).length > 0 && (
            <button
              type="button"
              onClick={() => setArchive((v) => !v)}
              aria-pressed={archive}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-secondary px-4 font-bold outline-none transition-colors hover:bg-tinted focus-visible:ring-[3px] focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              <SparklesIcon className="size-4" aria-hidden />
              Reports
            </button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <ReviewWidget
          key={archive ? "archive" : "bar"}
          archive={archive}
          onArchiveClose={() => setArchive(false)}
          months={data.months}
          reports={reports}
          storage={storage}
          onSave={async (month) => {
            const saved = await saveReport(month)
            setReports((prev) => ({ ...prev, [saved.month]: saved }))
          }}
        />

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          <Metric
            label="Cash"
            value={money(cash)}
            hint="Business accounts"
            tone={cash < 0 ? "default" : "success"}
          />
          <Metric label="Revenue" value={money(total.revenue)} hint={perMonth(total.revenue)} />
          <Metric
            label="Operating profit"
            value={money(total.operating)}
            hint={`${pct(opMargin)} margin`}
            tone={total.operating < 0 ? "default" : "success"}
          />
          <Metric
            label="Net profit"
            value={money(total.net)}
            hint={`${pct(netMargin)} margin`}
            tone={total.net < 0 ? "default" : "success"}
          />
          <Metric
            label="Net cash flow"
            value={money(total.cashFlow)}
            hint={perMonth(total.cashFlow)}
          />
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <div
            className="flex items-center gap-4 rounded-md bg-secondary p-4"
            title={
              covered.length > 0
                ? `Forecast: ${monthName(covered[0].month)}${
                    covered.length > 1 ? ` – ${monthName(covered.at(-1)!.month)}` : ""
                  }`
                : undefined
            }
          >
            <div
              className="relative size-16 shrink-0"
              role="progressbar"
              aria-label="Revenue against forecast"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={revRatio === null ? 0 : Math.min(Math.round(revRatio * 100), 100)}
            >
              <svg viewBox="0 0 64 64" className="size-full -rotate-90">
                <circle cx="32" cy="32" r="26" fill="none" strokeWidth="8" stroke="var(--tinted)" />
                {revRatio !== null && (
                  <circle
                    cx="32"
                    cy="32"
                    r="26"
                    fill="none"
                    strokeWidth="8"
                    strokeLinecap="round"
                    stroke="var(--success)"
                    strokeDasharray={2 * Math.PI * 26}
                    strokeDashoffset={2 * Math.PI * 26 * (1 - Math.min(revRatio, 1))}
                  />
                )}
              </svg>
              <span className="absolute inset-0 flex items-center justify-center text-sm font-bold">
                {revRatio === null ? "—" : `${Math.round(revRatio * 100)}%`}
              </span>
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="text-sm text-muted-foreground">Revenue vs forecast</span>
              <span className="text-lg leading-tight font-bold">
                {revRatio === null ? "—" : `${short(revActual)} / ${short(revPlan)}`}
              </span>
            </div>
          </div>
          <Metric
            label="Break-even revenue"
            value={money(health.breakEven)}
            hint={`Per month, covers costs and salary${
              health.taxShare > 0 ? ` and ${pct(health.taxShare)} tax reserve` : ""
            }`}
          />
          <Metric
            label="Cash runway"
            value={health.runway === null ? "—" : `${health.runway.toFixed(1)} months`}
            hint={`${money(cash)} at ${money(health.burn)} a month`}
          />
          <Metric
            label="Largest client share"
            value={pct(health.share)}
            hint={`${health.clients} ${health.clients === 1 ? "client" : "clients"}`}
          />
        </div>

        <Card>
          <CardHeader>
            <SectionLabel>Revenue and costs</SectionLabel>
          </CardHeader>
          <CardContent>
            <FlowChart
              data={series.map((r) => ({
                month: r.label,
                revenue: r.t.revenue,
                costs: r.t.costs,
              }))}
            />
          </CardContent>
        </Card>
        <div className="grid gap-2 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <SectionLabel>Margin</SectionLabel>
            </CardHeader>
            <CardContent>
              <MarginChart
                data={series.map((r) => ({
                  month: r.label,
                  operating: point(margin(r.t.operating, r.t.revenue)),
                  net: point(margin(r.t.net, r.t.revenue)),
                }))}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <SectionLabel>Closing cash</SectionLabel>
            </CardHeader>
            <CardContent>
              <CashChart
                data={series.map((r) => ({
                  month: r.label,
                  cash: r.m.closingCash,
                }))}
              />
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <SectionLabel>Spending by category</SectionLabel>
          </CardHeader>
          <CardContent>
            <SpendPie data={spend} />
          </CardContent>
        </Card>

        {portfolio.length > 0 && (
          <Card>
            <CardHeader>
              <SectionLabel>Businesses</SectionLabel>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead />
                    <TableHead className="text-right">Revenue</TableHead>
                    <TableHead className="text-right">Costs</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {portfolio.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-bold">
                        {b.notionProjectId ? (
                          <a
                            href={`https://app.notion.com/p/${b.notionProjectId}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link underline-offset-4 hover:underline"
                          >
                            {b.name}
                          </a>
                        ) : (
                          b.name
                        )}
                      </TableCell>
                      <TableCell className="text-right">{money(b.revenue)}</TableCell>
                      <TableCell className="text-right">{money(b.expense)}</TableCell>
                      <TableCell className="text-right font-bold">{money(b.revenue - b.expense)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Profit and loss</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead />
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">% of revenue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(
                  [
                    ["Revenue", total.revenue, true],
                    ["Operating costs", -total.costs, false],
                    ["Operating profit", total.operating, true],
                    ["Tax reserve", -total.tax, false],
                    ["Owner salary", -total.salary, false],
                    ["Net profit", total.net, true],
                    ["Owner transfers", -total.transfers, false],
                    ["Net cash flow", total.cashFlow, true],
                  ] as [string, number, boolean][]
                ).map(([name, amount, strong]) => (
                  <TableRow key={name} className={cn(strong && "bg-secondary")}>
                    <TableCell className={cn(strong && "font-bold")}>{name}</TableCell>
                    <TableCell className={cn("text-right", strong && "font-bold")}>
                      {money(amount)}
                    </TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {share(amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Transactions</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Date</TableHead>
                  <TableHead>Transaction</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.slice(0, 25).map((t, i) => {
                  const inflow = t.type === "Revenue" || t.type === "Transfer In"
                  return (
                    <TableRow key={`${t.date}-${i}`}>
                      <TableCell className="text-muted-foreground">{t.date}</TableCell>
                      <TableCell className="max-w-72 truncate">{t.transaction}</TableCell>
                      <TableCell className="text-muted-foreground">{t.category}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {t.account} {t.accountMask}
                      </TableCell>
                      <TableCell className={cn("text-right", inflow && "text-success")}>
                        {inflow ? "+" : "−"}฿{Math.round(t.amount).toLocaleString()}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </Shell>
  )
}

// The monthly report. The whole bar is the button. Closing it with the X saves that month's
// actuals vs forecast to the database; saved months are shown as they were saved.
function reviewMonthOf(months: FinanceMonth[]) {
  const closed = months.filter((m) => m.status === "past").at(-1)
  return {
    closed,
    month: closed ?? months.find((m) => m.status === "current") ?? months[0],
  }
}

const savedOn = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { day: "numeric", month: "short" })

function ReviewWidget({
  months,
  reports,
  storage,
  archive,
  onArchiveClose,
  onSave,
}: {
  months: FinanceMonth[]
  reports: Record<string, StoredReport>
  storage: boolean
  archive: boolean
  onArchiveClose: () => void
  onSave: (month: string) => Promise<void>
}) {
  const { closed, month: reviewMonth } = reviewMonthOf(months)
  const [open, setOpen] = useState(archive)
  const [dismissed, setDismissed] = useState(false)
  const [picked, setPicked] = useState(
    archive ? (Object.keys(reports).sort().at(-1) ?? reviewMonth.month) : reviewMonth.month
  )
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const live = months.find((m) => m.month === picked)
  const stored = reports[picked]
  // A report saved while the month was still running is not final once the month has closed.
  const stale = Boolean(stored && stored.data.status !== "past" && live?.status === "past")
  const saved = Boolean(stored) && !stale
  const month = (!stale ? stored?.data : undefined) ?? live ?? reviewMonth

  const choices = (
    archive ? Object.keys(reports) : Array.from(new Set([reviewMonth.month, ...Object.keys(reports)]))
  ).sort((a, b) => (a < b ? 1 : -1))

  async function save() {
    setBusy(true)
    setFailed(false)
    try {
      await onSave(picked)
      return true
    } catch {
      setFailed(true)
      return false
    } finally {
      setBusy(false)
    }
  }

  // Closing saves the report and removes the bar from the page; the report stays in the database.
  async function closeReport() {
    if (archive) return onArchiveClose()
    if ((!stored || (stale && !archive)) && storage && !(await save())) return
    setOpen(false)
    setDismissed(true)
  }

  const [y, m] = reviewMonth.month.split("-").map(Number)
  const reviewDate = `1 ${monthName(`${m === 12 ? y + 1 : y}-${String((m % 12) + 1).padStart(2, "0")}`)}`
  const total = month.lines.length
  const todo = improvements(month)
  const off = month.lines
    .filter((l) => l.off)
    .sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference))
  const key = ["Revenue", "Operating costs", "Closing cash"]
    .map((name) => line(month, name))
    .filter((l): l is NonNullable<typeof l> => Boolean(l))
  const reportActual = pnl([month], "actual")
  const reportPlan = pnl([month], "forecast")
  const reportMargin = margin(reportActual.operating, reportActual.revenue)
  const reportPlanMargin = margin(reportPlan.operating, reportPlan.revenue)
  const reviewReport = reports[reviewMonth.month]
  const reviewSaved = Boolean(
    reviewReport && (reviewReport.data.status === "past" || reviewMonth.status !== "past")
  )
  if (!archive && (reviewSaved || dismissed)) return null

  return (
    <section className="rounded-lg bg-(--pair-press-surface)">
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="finance-report"
          className="flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg p-5 text-left outline-none transition-colors hover:bg-(--pair-strong-surface) focus-visible:ring-[3px] focus-visible:ring-ring"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <SparklesIcon className="size-5 shrink-0" aria-hidden />
            <span className="text-lg font-bold">
              {archive ? "Saved reports" : "Monthly report"}
            </span>
            {!archive && (
              <>
                <Badge variant="secondary">{monthName(reviewMonth.month)}</Badge>
                {!closed && <Badge variant="secondary">Partial</Badge>}
                <Badge variant={reviewMonth.off === 0 ? "success" : "danger"}>
                  {reviewMonth.onTrack} / {reviewMonth.lines.length}
                </Badge>
              </>
            )}
            {archive ? (
              <Badge variant="success">Saved</Badge>
            ) : (
              <Badge variant="active">{reviewDate}</Badge>
            )}
          </span>
          {!open && (
            <ChevronDownIcon className="size-5 shrink-0" aria-hidden />
          )}
        </button>
        {open && (
          <button
            type="button"
            onClick={closeReport}
            disabled={busy}
            aria-label={saved || !storage || archive ? "Close report" : "Save and close report"}
            className="m-3 flex size-10 shrink-0 items-center justify-center self-center rounded-full bg-ink text-surface outline-none transition-opacity hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50"
          >
            <XIcon className="size-5" aria-hidden />
          </button>
        )}
      </div>

      {open && (
        <div id="finance-report" className="flex flex-col gap-4 px-5 pb-5">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <span className="sr-only">Report month</span>
              <select
                value={picked}
                onChange={(e) => setPicked(e.target.value)}
                className="h-9 rounded-full bg-(--pair-raised-surface) px-4 font-bold text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
              >
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {monthName(c)}
                    {reports[c] ? " · Saved" : ""}
                  </option>
                ))}
              </select>
            </label>
            {saved && stored && <Badge variant="success">Saved {savedOn(stored.savedAt)}</Badge>}
            {!saved && storage && <Badge variant="secondary">Not saved</Badge>}
            {!storage && <Badge variant="secondary">Storage unavailable</Badge>}
            {failed && <Badge variant="danger">Not saved</Badge>}
            {busy && <Badge variant="secondary">Saving</Badge>}
            {stored && live && storage && (
              <button
                type="button"
                onClick={save}
                disabled={busy}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-(--pair-raised-surface) px-4 font-bold outline-none transition-colors hover:bg-(--pair-strong-surface) focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50"
              >
                <RefreshCwIcon className="size-4" aria-hidden />
                Update
              </button>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col gap-3">
              <div>
                <p className="text-sm text-ink-soft">{monthName(month.month)}</p>
                <p className="text-3xl font-bold">
                  {month.onTrack} / {total}
                </p>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-(--pair-strong-surface)"
                role="img"
                aria-label={`${month.onTrack} of ${total} lines on track`}
              >
                <div
                  className="h-full bg-success"
                  style={{ width: `${(month.onTrack / total) * 100}%` }}
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {key.map((l) => (
                <div key={l.line} className="rounded-md bg-(--pair-raised-surface) p-4">
                  <p className="text-sm text-ink-soft">{l.line}</p>
                  <p className="text-xl font-bold">{money(l.actual)}</p>
                  <p className="text-xs text-ink-soft">
                    {money(l.forecast)} · {signedMoney(l.difference)}
                  </p>
                </div>
              ))}
              <div className="rounded-md bg-(--pair-raised-surface) p-4">
                <p className="text-sm text-ink-soft">Operating margin</p>
                <p className="text-xl font-bold">{pct(reportMargin)}</p>
                <p className="text-xs text-ink-soft">{pct(reportPlanMargin)} forecast</p>
              </div>
            </div>
          </div>

          <div className="rounded-md bg-(--pair-raised-surface) p-4">
            <p className="mb-2 flex items-center gap-2 text-xs font-bold tracking-widest text-ink-soft uppercase">
              <SparklesIcon className="size-3" aria-hidden />
              To improve
            </p>
            {todo.length > 0 ? (
              <ul className="flex flex-col gap-1.5">
                {todo.map((t) => (
                  <li key={t} className="flex gap-2">
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-foreground" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-success">All lines within 10%</p>
            )}
          </div>

          {off.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Off forecast</TableHead>
                  <TableHead className="text-right">Actual</TableHead>
                  <TableHead className="text-right">Forecast</TableHead>
                  <TableHead className="text-right">Difference</TableHead>
                  <TableHead className="text-right">%</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {off.map((l) => (
                  <TableRow key={l.line}>
                    <TableCell className="font-bold">{l.line}</TableCell>
                    <TableCell className="text-right">{money(l.actual)}</TableCell>
                    <TableCell className="text-right text-ink-soft">
                      {money(l.forecast)}
                    </TableCell>
                    <TableCell className="text-right">{signedMoney(l.difference)}</TableCell>
                    <TableCell className="text-right">
                      {l.forecast === 0
                        ? "—"
                        : `${l.difference < 0 ? "−" : "+"}${Math.round((Math.abs(l.difference) / Math.abs(l.forecast)) * 100)}%`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
    </section>
  )
}

function Shell({
  children,
  action,
}: {
  children: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 px-2 pt-2">
        <h1 className="text-2xl font-bold">Finance</h1>
        {action}
      </div>
      {children}
    </div>
  )
}
