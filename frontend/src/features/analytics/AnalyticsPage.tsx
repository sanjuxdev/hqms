import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Clock3, Download, Gauge, Stethoscope, Users } from "lucide-react";

import { api } from "../../api/client";
import type { MetricsSummary } from "../../api/types";
import {
  Badge,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  EmptyState,
  ErrorState,
  Skeleton,
  StatCard,
  TextInput,
  type Column,
} from "../../design/primitives";
import { Page, PageHeader } from "../../design/patterns/Page";
import { formatMinutes, formatPercent } from "../../lib/format";

function utcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function rangeQuery(days: number): string {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - (days - 1));
  return `?start_date=${utcDate(start)}&end_date=${utcDate(end)}`;
}

const RANGES = [
  { id: "1", label: "Today" },
  { id: "7", label: "7 days" },
  { id: "30", label: "30 days" },
  { id: "custom", label: "Custom" },
];

const PRIORITY_COLORS = {
  EMERGENCY: "#ef4444",
  URGENT: "#f59e0b",
  ROUTINE: "#16a34a",
} as const;

function customQuery(start: string, end: string): string {
  const params = new URLSearchParams();
  if (start) params.set("start_date", start);
  if (end) params.set("end_date", end);
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Smoothly counts a numeric KPI from 0 up to the target value on mount or change. */
function useCountUp(target: number, duration = 680): number {
  const [value, setValue] = useState(target);
  useEffect(() => {
    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || !Number.isFinite(target)) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(target * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration, target]);
  return value;
}

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
}

function EditorialTooltip({
  active,
  payload,
  label,
  formatter,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
  formatter?: (value: number) => string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="analytics-tooltip">
      {label ? <div className="analytics-tooltip-title">{label}</div> : null}
      {payload.map((entry, idx) => (
        <div className="analytics-tooltip-row" key={`${entry.name}-${idx}`}>
          <span className="row" style={{ gap: 6, alignItems: "center" }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 999,
                background: entry.color ?? "#18181b",
                display: "inline-block",
              }}
            />
            <span className="muted">{entry.name}</span>
          </span>
          <strong>
            {typeof entry.value === "number"
              ? formatter
                ? formatter(entry.value)
                : Number.isInteger(entry.value)
                  ? entry.value
                  : entry.value.toFixed(1)
              : entry.value}
          </strong>
        </div>
      ))}
    </div>
  );
}

function TriageBreakdown({ summary }: { summary: MetricsSummary | undefined }) {
  const rows = useMemo(() => {
    if (!summary) return [];
    return (["EMERGENCY", "URGENT", "ROUTINE"] as const).map((key) => ({
      triage: key,
      label: key.charAt(0) + key.slice(1).toLowerCase(),
      count: summary.by_triage[key]?.count ?? 0,
      mean: summary.by_triage[key]?.wait_mean_min,
      median: summary.by_triage[key]?.wait_median_min,
      p90: summary.by_triage[key]?.wait_p90_min,
    }));
  }, [summary]);

  const totalVisits = Math.max(
    1,
    rows.reduce((sum, r) => sum + r.count, 0),
  );

  const columns: Column<(typeof rows)[number]>[] = [
    {
      key: "triage",
      header: "Priority",
      render: (row) => (
        <Badge
          tone={
            row.triage === "EMERGENCY"
              ? "danger"
              : row.triage === "URGENT"
                ? "warning"
                : "success"
          }
        >
          {row.label}
        </Badge>
      ),
    },
    { key: "count", header: "Visits", render: (row) => row.count, numeric: true },
    { key: "mean", header: "Mean", render: (row) => formatMinutes(row.mean), numeric: true },
    { key: "median", header: "Median", render: (row) => formatMinutes(row.median), numeric: true },
    { key: "p90", header: "P90", render: (row) => formatMinutes(row.p90), numeric: true },
  ];

  return (
    <>
      <DataTable
        caption="Wait time breakdown by triage level"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.triage}
      />
      <div className="analytics-mix-list" aria-label="Priority share">
        {rows.map((row, idx) => {
          const share = Math.round((row.count / totalVisits) * 100);
          return (
            <div className="analytics-mix-row" key={row.triage}>
              <div className="analytics-mix-head">
                <span className="row" style={{ gap: 6, alignItems: "center" }}>
                  <span
                    className={`legend-dot legend-dot--${idx + 1}`}
                    aria-hidden="true"
                  />
                  <strong>{row.label}</strong>
                </span>
                <span className="mono muted">
                  {row.count} visits · {share}%
                </span>
              </div>
              <div className="analytics-mix-track">
                <div
                  className="analytics-mix-fill"
                  style={{
                    width: `${share}%`,
                    background: PRIORITY_COLORS[row.triage],
                    animationDelay: `${idx * 90}ms`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export function AnalyticsPage() {
  const [rangeId, setRangeId] = useState("1");
  const [customStart, setCustomStart] = useState(utcDate(new Date()));
  const [customEnd, setCustomEnd] = useState(utcDate(new Date()));
  const query =
    rangeId === "custom"
      ? customQuery(customStart, customEnd)
      : rangeQuery(Number(rangeId));

  const summaryQuery = useQuery({
    queryKey: ["analytics", "summary", query],
    queryFn: () => api.summary(query),
  });
  const hourlyQuery = useQuery({
    queryKey: ["analytics", "hourly", query],
    queryFn: () => api.hourly(query),
  });
  const exportHref = `/api/stats/export.csv${query}`;

  const summary = summaryQuery.data;
  const animatedVisits = useCountUp(summary?.total_entries ?? 0);
  const animatedThroughput = useCountUp(summary?.throughput_per_hour ?? 0);
  const animatedNoShow = useCountUp(summary?.no_show_rate ?? 0);

  const waitData = useMemo(() => {
    if (!summary) return [];
    return (["EMERGENCY", "URGENT", "ROUTINE"] as const).map((key) => ({
      triage: key.charAt(0) + key.slice(1).toLowerCase(),
      Mean: summary.by_triage[key]?.wait_mean_min ?? 0,
      Median: summary.by_triage[key]?.wait_median_min ?? 0,
      P90: summary.by_triage[key]?.wait_p90_min ?? 0,
    }));
  }, [summary]);

  const hourlyData = useMemo(
    () =>
      (hourlyQuery.data ?? []).map((point) => ({
        hour: new Date(point.hour).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        Arrivals: point.arrivals,
        Completions: point.completions,
      })),
    [hourlyQuery.data],
  );

  const completionRate = summary ? Math.max(0, 1 - summary.no_show_rate) : 1;
  const hasData = (summary?.total_entries ?? 0) > 0;

  return (
    <Page>
      <PageHeader
        eyebrow="Insights"
        title="Analytics & reports"
        subtitle="Live operational insights computed from patient arrival and consultation timestamps in UTC."
        actions={
          <>
            <span className="analytics-live-pill">
              <span className="analytics-live-dot" aria-hidden="true" />
              Live metrics
            </span>
            <div className="segmented" role="group" aria-label="Date range">
              {RANGES.map((range) => (
                <button
                  key={range.id}
                  type="button"
                  className="btn"
                  aria-pressed={rangeId === range.id}
                  onClick={() => setRangeId(range.id)}
                >
                  {range.label}
                </button>
              ))}
            </div>
            <a className="btn btn-outline" href={exportHref} download>
              <Download size={15} aria-hidden="true" /> Export CSV
            </a>
          </>
        }
      />

      {rangeId === "custom" ? (
        <Card className="analytics-chart-card">
          <CardBody className="row wrap" style={{ gap: "var(--space-3)" }}>
            <div style={{ maxWidth: 190 }}>
              <label className="field-label" htmlFor="analytics-start">
                From
              </label>
              <TextInput
                id="analytics-start"
                type="date"
                value={customStart}
                max={customEnd || undefined}
                onChange={(event) => setCustomStart(event.target.value)}
              />
            </div>
            <div style={{ maxWidth: 190 }}>
              <label className="field-label" htmlFor="analytics-end">
                To
              </label>
              <TextInput
                id="analytics-end"
                type="date"
                value={customEnd}
                min={customStart || undefined}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </div>
            <span className="faint" style={{ fontSize: "var(--text-xs)", alignSelf: "end" }}>
              Stored in UTC. Range is inclusive.
            </span>
          </CardBody>
        </Card>
      ) : null}

      {summaryQuery.isLoading ? (
        <div className="kpi-grid">
          {[0, 1, 2, 3].map((card) => (
            <Skeleton key={card} height={118} />
          ))}
        </div>
      ) : summaryQuery.isError ? (
        <ErrorState
          title="Analytics could not be loaded"
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : (
        <>
          <section className="kpi-grid analytics-kpi-grid" aria-label="Key indicators">
            <StatCard
              label="Visits"
              value={Math.round(animatedVisits)}
              hint="total patient arrivals"
              icon={<Users size={16} />}
            />
            <StatCard
              label="Throughput"
              value={`${animatedThroughput.toFixed(1)}/h`}
              hint="completed visits per hour"
              icon={<Gauge size={16} />}
            />
            <StatCard
              label="Service mean"
              value={formatMinutes(summary?.service_mean_min)}
              hint="average room consultation"
              icon={<Stethoscope size={16} />}
            />
            <StatCard
              label="No-show rate"
              value={formatPercent(animatedNoShow)}
              hint="of finished visits"
              icon={<Clock3 size={16} />}
            />
          </section>

          {!hasData ? (
            <EmptyState
              title="No queue activity in this range"
              description="Pick a wider date range or run the Auto Simulation inside Live 3D to generate live traffic."
            />
          ) : (
            <div key={rangeId} className="stack" style={{ gap: "var(--space-5)" }}>
              <div className="grid-2">
                <Card className="analytics-chart-card">
                  <CardHeader
                    title="Wait by triage"
                    description="Minutes from arrival to service start (mean, median, p90)."
                  />
                  <CardBody>
                    <div className="chart-wrap">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={waitData} barGap={6}>
                          <defs>
                            <linearGradient id="waitMeanGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#18181b" stopOpacity={0.95} />
                              <stop offset="100%" stopColor="#52525b" stopOpacity={0.78} />
                            </linearGradient>
                            <linearGradient id="waitMedianGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#16a34a" stopOpacity={0.92} />
                              <stop offset="100%" stopColor="#86efac" stopOpacity={0.72} />
                            </linearGradient>
                            <linearGradient id="waitP90Grad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.96} />
                              <stop offset="100%" stopColor="#fde68a" stopOpacity={0.75} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e9e2d6" vertical={false} />
                          <XAxis dataKey="triage" stroke="#5a5751" fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke="#5a5751" fontSize={12} unit="m" tickLine={false} axisLine={false} />
                          <Tooltip content={<EditorialTooltip formatter={(v) => `${v.toFixed(1)} min`} />} />
                          <Legend />
                          <Bar
                            dataKey="Mean"
                            fill="url(#waitMeanGrad)"
                            radius={[8, 8, 2, 2]}
                            isAnimationActive
                            animationDuration={750}
                          />
                          <Bar
                            dataKey="Median"
                            fill="url(#waitMedianGrad)"
                            radius={[8, 8, 2, 2]}
                            isAnimationActive
                            animationDuration={900}
                          />
                          <Bar
                            dataKey="P90"
                            fill="url(#waitP90Grad)"
                            radius={[8, 8, 2, 2]}
                            isAnimationActive
                            animationDuration={1050}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </CardBody>
                </Card>

                <Card className="analytics-chart-card">
                  <CardHeader
                    title="Arrivals and completions"
                    description="Smooth hourly clinic flow curve."
                  />
                  <CardBody>
                    <div className="chart-wrap">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={hourlyData}>
                          <defs>
                            <linearGradient id="arrivalsFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#18181b" stopOpacity={0.22} />
                              <stop offset="100%" stopColor="#ffd9cb" stopOpacity={0.02} />
                            </linearGradient>
                            <linearGradient id="completionsFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#16a34a" stopOpacity={0.28} />
                              <stop offset="100%" stopColor="#e1fdce" stopOpacity={0.04} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e9e2d6" vertical={false} />
                          <XAxis dataKey="hour" stroke="#5a5751" fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke="#5a5751" fontSize={12} allowDecimals={false} tickLine={false} axisLine={false} />
                          <Tooltip content={<EditorialTooltip />} />
                          <Legend />
                          <Area
                            type="monotone"
                            dataKey="Arrivals"
                            stroke="#18181b"
                            strokeWidth={2.5}
                            fill="url(#arrivalsFill)"
                            activeDot={{ r: 5, fill: "#18181b", stroke: "#fffdf9", strokeWidth: 2 }}
                            isAnimationActive
                            animationDuration={950}
                          />
                          <Area
                            type="monotone"
                            dataKey="Completions"
                            stroke="#16a34a"
                            strokeWidth={2.5}
                            fill="url(#completionsFill)"
                            activeDot={{ r: 5, fill: "#16a34a", stroke: "#fffdf9", strokeWidth: 2 }}
                            isAnimationActive
                            animationDuration={1150}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </CardBody>
                </Card>
              </div>

              <div className="grid-2">
                <Card className="analytics-chart-card">
                  <CardHeader
                    title="Completed vs did not finish"
                    description="Completion ratio across finished visits in this range."
                  />
                  <CardBody>
                    {summary ? (
                      <div className="analytics-donut-wrap">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={[
                                { name: "No-show", value: summary.no_show_rate },
                                { name: "Completed", value: completionRate },
                              ]}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={70}
                              outerRadius={102}
                              paddingAngle={4}
                              cornerRadius={8}
                              isAnimationActive
                              animationDuration={950}
                            >
                              <Cell fill="#f59e0b" />
                              <Cell fill="#16a34a" />
                            </Pie>
                            <Tooltip
                              content={<EditorialTooltip formatter={(value) => formatPercent(value)} />}
                            />
                            <Legend />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="analytics-donut-center" aria-hidden="true">
                          <span className="analytics-donut-value">
                            {formatPercent(completionRate)}
                          </span>
                          <span className="analytics-donut-label">completed</span>
                        </div>
                      </div>
                    ) : null}
                  </CardBody>
                </Card>

                <Card className="analytics-chart-card">
                  <CardHeader
                    title="Wait breakdown"
                    description="Mean, median, p90 minutes and visit share per triage tier."
                  />
                  <CardBody>
                    <TriageBreakdown summary={summary} />
                  </CardBody>
                </Card>
              </div>

              {hourlyQuery.isError ? (
                <ErrorState title="Hourly breakdown failed to load" onRetry={() => void hourlyQuery.refetch()} />
              ) : null}
            </div>
          )}
        </>
      )}
    </Page>
  );
}
