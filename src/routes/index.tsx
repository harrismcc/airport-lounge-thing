import { createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock3,
  Plane,
  RefreshCw,
  Search,
  Server,
  Timer,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Dashboard, LoungeRow } from "../../lib/dashboard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/")({ component: Overview });

const PROVIDERS: Record<string, string> = { waitwell: "WaitWell", waitwhile: "Waitwhile", moviik: "Moviik" };

function age(now: number, taken: number | null) {
  if (taken === null) return "Never";
  const minutes = Math.floor((now - taken) / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h ago` : `${Math.floor(minutes / 1440)}d ago`;
}

function stale(row: LoungeRow, now: number) {
  return row.taken !== null && now - row.taken > (row.open === false ? 17 : 3) * 60000;
}

function HealthPanel({ data, children }: { data: Dashboard; children: React.ReactNode }) {
  return (
    <section className="panel min-w-0 p-5 sm:p-6">
      <h2>
        <Activity /> Scraper health
      </h2>
      {Object.entries(data.health).map(([provider, status]) => {
        const rows = data.lounges.filter((row) => row.provider === provider);
        const current = rows.filter((row) => row.taken !== null && !stale(row, data.now)).length;
        const last = Math.max(...rows.map((row) => row.taken ?? 0));
        const errors = Object.values(status.errors);
        const paused = status.pausedUntil > data.now;
        const label = paused
          ? "Paused"
          : status.writeFailed && !status.running
            ? "Write failed"
            : errors.length
              ? "Degraded"
              : status.running
                ? "Polling"
                : !last
                  ? "Waiting"
                  : current !== rows.length
                    ? "Stale"
                    : "Healthy";
        return (
          <div key={provider} className="border-b py-4">
            <div className="flex items-center gap-2 font-semibold">
              <Server size={16} className="muted" />
              {PROVIDERS[provider] ?? provider}
              <span
                className={`badge ml-auto ${label === "Healthy" ? "good" : status.running || label === "Waiting" ? "" : "warn"}`}
              >
                {label}
              </span>
            </div>
            <div className="muted mt-3 flex justify-between text-xs">
              <span>
                {current} of {rows.length} current
              </span>
              <span>Last read: {age(data.now, last || null)}</span>
            </div>
            <div className="mt-3 flex h-2 gap-0.5" aria-hidden>
              {rows.map((row) => (
                <div
                  key={row.site_id}
                  className={`flex-1 rounded-xs ${status.errors[row.site_id] || stale(row, data.now) ? "bg-amber-400" : row.taken ? "bg-emerald-500" : "bg-gray-200"}`}
                />
              ))}
            </div>
            {!!errors.length && (
              <p className="mt-2 text-xs text-amber-800">
                {errors.length} failed · {errors[0]}
                {paused && ` · Retry in ${Math.ceil((status.pausedUntil - data.now) / 60000)}m`}
              </p>
            )}
          </div>
        );
      })}
      {children}
    </section>
  );
}

const series = [
  { key: "average", count: "samples", name: "Provider", color: "#f56216" },
  { key: "estimated", count: "estimates", name: "Queue-based estimate", color: "#2563eb" },
] as const;

function hourLabel(hour: number) {
  return `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`;
}

function BusyHours({ data, loading }: { data: Dashboard; loading: boolean }) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    ...data.hourly.find((row) => row.local_hour === hour),
  }));
  const busiest = hours.filter((row) => row.known).sort((a, b) => b.mean! - a.mean!)[0];
  return (
    <section className="panel min-w-0 p-5 sm:p-6">
      <h2>
        <Clock3 /> Busy hours
      </h2>
      {loading || !busiest ? (
        <p className="grid h-44 place-items-center text-xs muted">
          {loading ? "Loading…" : "No open queue counts in this period."}
        </p>
      ) : (
        <>
          <p className="mt-4 text-xs muted">
            <strong className="mr-2 text-xl text-stone-900">{hourLabel(busiest.hour)}</strong> highest average ·{" "}
            {busiest.mean!.toFixed(1)} waiting
          </p>
          <div className="mt-5 h-40 text-xs">
            <ResponsiveContainer>
              <BarChart data={hours}>
                <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dddeda" />
                <XAxis
                  dataKey="hour"
                  tickFormatter={hourLabel}
                  ticks={[0, 6, 12, 18]}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={9}
                />
                <YAxis width={28} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip
                  labelFormatter={(h) => `${hourLabel(Number(h))} local time`}
                  formatter={(value, _, item) => [
                    `${Number(value).toFixed(1)} (${item.payload.known} readings)`,
                    "Avg. waiting",
                  ]}
                />
                <Bar dataKey="mean" fill="#6366d9" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-3 text-xs muted">Average queue length by hour in each airport’s local time.</p>
        </>
      )}
    </section>
  );
}

function History({
  data,
  hours,
  setHours,
  site,
  setSite,
  loading,
}: {
  data: Dashboard;
  hours: number;
  setHours: (hours: number) => void;
  site: string;
  setSite: (id: string) => void;
  loading: boolean;
}) {
  const peak = Math.max(...data.points.map((p) => p.peak ?? 0));
  const points = Array.from({ length: 72 }, (_, bucket) => ({
    time: data.start + bucket * data.step,
    readings: 0,
    ...data.queues.find((q) => q.bucket === bucket),
    ...data.points.find((p) => p.bucket === bucket),
  }));
  const known = data.queues.reduce((sum, q) => sum + q.known, 0);
  const waiting = data.queues.reduce((sum, q) => sum + q.known * (q.mean ?? 0), 0);
  const empty = data.queues.reduce((sum, q) => sum + q.empty, 0);
  const longest = Math.max(...data.queues.map((q) => q.longest ?? 0));
  const readings = data.queues.reduce((sum, q) => sum + q.readings, 0);
  const format = new Intl.DateTimeFormat(
    "en-US",
    hours === 168 ? { weekday: "short" } : { hour: "numeric", minute: "2-digit" },
  );
  const timeline = (
    <XAxis
      dataKey="time"
      ticks={hours === 168 ? points.filter((_, i) => i % 10 === 5).map((p) => p.time) : undefined}
      tickFormatter={(t) => format.format(t)}
      axisLine={false}
      tickLine={false}
      minTickGap={20}
      tickMargin={10}
    />
  );
  return (
    <div id="history" className="grid gap-5 lg:grid-cols-[1.8fr_1fr]">
      <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Overview</h1>
        <div className="flex items-center gap-2 max-sm:w-full">
          <label className="relative min-w-0 max-sm:flex-1">
            <select
              aria-label="Lounge history"
              value={site}
              onChange={(e) => setSite(e.target.value)}
              className="h-8 w-full max-w-52 appearance-none truncate rounded-lg border bg-white pl-3 pr-7 text-xs font-medium"
            >
              <option value="">All lounges</option>
              {data.lounges.map((row) => (
                <option key={row.site_id} value={row.site_id}>
                  {row.name}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-2 right-2" />
          </label>
          <div className="flex rounded-lg bg-stone-200/70 p-0.5">
            {[6, 24, 168].map((h) => (
              <Button
                key={h}
                variant="ghost"
                aria-pressed={hours === h}
                onClick={() => setHours(h)}
                className="h-7 px-2.5 text-xs aria-pressed:bg-white aria-pressed:shadow-sm"
              >
                {h === 168 ? "7d" : `${h}h`}
              </Button>
            ))}
          </div>
        </div>
      </div>
      <section className="panel min-w-0 p-5 sm:p-6">
        <h2>
          <Timer /> Wait times
        </h2>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2 text-xs muted">
          {series.map(({ key, count, name, color }) => {
            const n = data.points.reduce((sum, p) => sum + p[count], 0);
            const total = data.points.reduce((sum, p) => sum + p[count] * (p[key] ?? 0), 0);
            return (
              <div key={key}>
                <div className="flex items-center gap-1.5">
                  <span className="h-0.5 w-4" style={{ background: color }} />
                  {name}
                </div>
                <strong className="text-xl tracking-tight text-stone-900">
                  {n && !loading ? `${(total / n).toFixed(1)} min` : "—"}
                </strong>{" "}
                avg
              </div>
            );
          })}
          {data.points.some((p) => p.samples) && !loading && (
            <span className="mb-1 ml-auto">Provider peak: {peak} min</span>
          )}
        </div>
        <div className="mt-5 h-44 text-xs">
          {loading || !data.points.length ? (
            <p className="grid h-full place-items-center muted">
              {loading ? "Loading history…" : "No open-queue wait estimates in this period."}
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={points} syncId="timeline" margin={{ top: 6, right: 14, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ff782c" stopOpacity={0.32} />
                    <stop offset="100%" stopColor="#ff782c" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dddeda" />
                {timeline}
                <YAxis width={32} tickLine={false} axisLine={false} allowDecimals={false} />
                <Tooltip
                  labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                  formatter={(v, name, item) => {
                    const count = item.dataKey === "average" ? item.payload.samples : item.payload.estimates;
                    return [`${Number(v).toFixed(1)} min (${count} readings)`, name];
                  }}
                />
                {series.map(({ key, name, color }) => (
                  <Area
                    key={key}
                    name={name}
                    dataKey={key}
                    type="monotone"
                    stroke={color}
                    strokeWidth={2.5}
                    fill={key === "average" ? "url(#fill)" : "none"}
                    isAnimationActive={false}
                    dot={({ cx, cy, index }) => (
                      <circle
                        key={index}
                        cx={cx}
                        cy={cy}
                        r={
                          points[index]?.[key] != null &&
                          points[index - 1]?.[key] == null &&
                          points[index + 1]?.[key] == null
                            ? 3
                            : 0
                        }
                        fill={color}
                      />
                    )}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          )}
        </div>
        <p className="mt-3 text-xs muted">
          Blue uses queue decreases over the prior 30 minutes. Gaps mean too little data or movement. Each line
          averages its available readings.
        </p>
      </section>
      <HealthPanel data={data}>
        <div className="mt-4 flex justify-between text-xs muted">
          <span>Readings · {site ? "selected lounge" : "all lounges"}</span>
          <strong className="text-stone-900">{loading ? "—" : readings.toLocaleString()}</strong>
        </div>
        <div className="mt-2 h-12 text-xs">
          {!loading && (
            <ResponsiveContainer>
              <BarChart data={points} barCategoryGap="10%" margin={{ left: 0, right: 0, top: 1, bottom: 0 }}>
                <XAxis hide dataKey="time" />
                <Tooltip position={{ y: -64 }} labelFormatter={(t) => new Date(Number(t)).toLocaleString()} />
                <Bar dataKey="readings" name="Readings" fill="#059669" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <p className="mt-2 text-xs muted">Per {data.step / 60000} min · Closed queues update less often.</p>
      </HealthPanel>
      <section className="panel min-w-0 p-5 sm:p-6">
        <h2>
          <Users /> Queue length
        </h2>
        {loading || !known ? (
          <p className="grid h-44 place-items-center text-xs muted">
            {loading ? "Loading…" : "No open queue counts in this period."}
          </p>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap items-baseline gap-x-5 text-xs muted">
              <span>
                <strong className="mr-1 text-xl text-stone-900">{(waiting / known).toFixed(1)}</strong> avg waiting
              </span>
              <span>
                <strong className="mr-1 text-xl text-stone-900">{longest}</strong> peak
              </span>
              <span>
                <strong className="mr-1 text-xl text-stone-900">{Math.round((100 * empty) / known)}%</strong> empty
              </span>
            </div>
            <div className="mt-5 h-40 text-xs">
              <ResponsiveContainer>
                <AreaChart data={points} syncId="timeline" margin={{ top: 6, right: 14, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 4" stroke="#dddeda" />
                  {timeline}
                  <YAxis width={32} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip
                    labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                    formatter={(v, name, item) => [
                      `${Number(v).toFixed(1)} (${item.payload.known} readings)`,
                      name,
                    ]}
                  />
                  <Area
                    dataKey="mean"
                    name="Avg. waiting"
                    stroke="#0d9488"
                    strokeWidth={2.5}
                    fill="#ccfbf1"
                    fillOpacity={0.65}
                    isAnimationActive={false}
                    dot={({ cx, cy, index }) => (
                      <circle
                        key={index}
                        cx={cx}
                        cy={cy}
                        r={points[index]?.known && !points[index - 1]?.known && !points[index + 1]?.known ? 3 : 0}
                        fill="#0d9488"
                      />
                    )}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-3 text-xs muted">
              Average positions per open queue reading.{" "}
              {!site || data.lounges.find((row) => String(row.site_id) === site)?.provider === "waitwhile"
                ? "Waitwhile lounges count parties, not guests."
                : "Gaps indicate missing counts or closed queues."}
            </p>
          </>
        )}
      </section>
      <BusyHours data={data} loading={loading} />
    </div>
  );
}

function Lounges({ data, select }: { data: Dashboard; select: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [descending, setDescending] = useState(true);
  const rows = data.lounges.filter((row) =>
    `${row.airport ?? ""} ${row.name} ${row.provider}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  function wait(row: LoungeRow) {
    return row.open && !stale(row, data.now) ? row.wait_minutes : null;
  }
  rows.sort((a, b) => {
    const x = wait(a),
      y = wait(b);
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return descending ? y - x : x - y;
  });
  return (
    <section className="panel mt-5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6">
        <h2>
          Lounge queues <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs muted">{rows.length}</span>
        </h2>
        <label className="relative w-full sm:w-64">
          <Search size={16} className="absolute top-2.5 left-3 muted" />
          <Input
            type="search"
            aria-label="Search lounges"
            placeholder="Search lounge or airport"
            className="rounded-lg pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <table className="w-full text-left">
        <thead>
          <tr>
            <th>Lounge</th>
            <th className="max-md:hidden">Scraper</th>
            <th>Status</th>
            <th aria-sort={descending ? "descending" : "ascending"}>
              <button className="flex items-center gap-1" onClick={() => setDescending(!descending)}>
                Wait {descending ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
              </button>
            </th>
            <th className="max-sm:hidden">In queue</th>
            <th className="max-sm:hidden">Last read</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const error = data.health[row.provider]?.errors[row.site_id];
            const status = stale(row, data.now)
              ? "Stale"
              : row.open === false
                ? "Closed"
                : row.queue_full
                  ? "Full"
                  : row.open
                    ? "Open"
                    : "Unknown";
            return (
              <tr key={row.site_id}>
                <td>
                  <button
                    className="flex flex-wrap items-center gap-2 text-left font-medium hover:text-orange-700 sm:gap-3"
                    onClick={() => select(String(row.site_id))}
                  >
                    <span className="airport">{row.airport ?? "—"}</span>
                    {row.name}
                  </button>
                </td>
                <td className="muted max-md:hidden">{PROVIDERS[row.provider] ?? row.provider}</td>
                <td>
                  <span
                    className={`badge ${status === "Open" ? "good" : status === "Full" || status === "Stale" ? "warn" : ""}`}
                  >
                    {status}
                  </span>
                  {error && <div className="text-xs text-amber-800">{error}</div>}
                </td>
                <td className="font-semibold whitespace-nowrap">
                  {wait(row) === null ? "—" : `${wait(row)} min`}
                </td>
                <td className="max-sm:hidden">
                  {!row.open || stale(row, data.now) || row.waiting == null
                    ? "—"
                    : `${row.waiting}${row.provider === "waitwhile" ? " parties" : ""}`}
                </td>
                <td className="muted max-sm:hidden">{age(data.now, row.taken)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="p-8 text-center muted">No matching lounges.</p>}
    </section>
  );
}

function Overview() {
  const [hours, setHours] = useState(24);
  const [site, setSite] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [result, setResult] = useState<{ url: string; data: Dashboard }>();
  const url = `/api/dashboard?hours=${hours}${site ? `&site=${site}` : ""}`;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setBusy(true);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!controller.signal.aborted) {
          setResult({ url, data });
          setFailed(false);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    load();
    const timer = setInterval(load, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [url, refresh]);
  const data = result?.data;
  return (
    <>
      <header className="border-b bg-white">
        <div className="wrap flex h-16 items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-orange-600 text-white">
            <Plane size={21} fill="currentColor" />
          </span>
          <span className="text-lg font-bold tracking-tight">Lounge Radar</span>
          <span className="muted ml-auto hidden text-xs sm:inline">Auto-refresh · 30s</span>
          <div className="flex items-center gap-3 text-xs muted max-sm:ml-auto">
            {data && `Updated ${new Date(data.now).toLocaleTimeString()}`}
            <Button
              aria-label="Refresh dashboard"
              disabled={busy}
              variant="outline"
              size="icon"
              onClick={() => setRefresh(refresh + 1)}
            >
              <RefreshCw className={busy ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>
      </header>
      <main className="wrap py-7">
        {failed ? (
          <p role="alert" className="panel p-6">
            Couldn’t refresh the dashboard. Retrying in 30 seconds.
          </p>
        ) : data ? (
          <>
            <History {...{ data, site, setSite, hours, setHours }} loading={url !== result?.url} />
            <Lounges
              data={data}
              select={(id) => {
                setSite(id);
                document.getElementById("history")?.scrollIntoView();
              }}
            />
          </>
        ) : (
          <p className="panel p-6">Loading readings…</p>
        )}
      </main>
    </>
  );
}
