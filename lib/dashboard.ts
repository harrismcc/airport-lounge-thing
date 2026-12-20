import { withDb } from "./database";
import type { Health } from "./recorder";

export interface LoungeRow {
  site_id: number;
  airport: string | null;
  name: string;
  provider: string;
  taken: number | null;
  open: boolean | null;
  queue_full: boolean | null;
  waiting: number | null;
  wait_minutes: number | null;
}

interface Point {
  bucket: number;
  average: number | null;
  peak: number | null;
  samples: number;
  estimated: number | null;
  estimates: number;
}

interface QueueStats {
  bucket: number | null;
  local_hour: number | null;
  readings: number;
  known: number;
  empty: number;
  mean: number | null;
  longest: number | null;
}

export async function dashboard(path: string, health: Record<string, Health>, params: URLSearchParams) {
  const hours = Number(params.get("hours") ?? 24);
  const site = params.has("site") ? Number(params.get("site")) : null;
  if (![6, 24, 168].includes(hours) || (site !== null && !Number.isSafeInteger(site))) {
    return new Response("Invalid filter", { status: 400 });
  }
  const now = Date.now();
  const start = now - hours * 3600000;
  const step = (hours * 3600000) / 72;
  return withDb(path, async (db) => {
    const latest = await db.runAndReadAll(`
      SELECT site_id, airport, name, provider, epoch_ms(taken_at)::DOUBLE AS taken,
             open, queue_full, waiting, wait_minutes
      FROM lounges LEFT JOIN (
        SELECT DISTINCT ON (site_id) site_id, taken_at, open, queue_full, waiting, wait_minutes
        FROM readings ORDER BY site_id, taken_at DESC
      ) USING (site_id) ORDER BY airport, name`);
    const history = await db.runAndReadAll(
      `
      WITH observations AS (
        SELECT site_id, taken_at, open, wait_minutes, waiting,
               lag(CASE WHEN open THEN waiting END) OVER lounge AS previous,
               taken_at - lag(taken_at) OVER lounge AS gap
        FROM readings JOIN lounges USING (site_id)
        WHERE taken_at >= to_timestamp($1 / 1000.0) - INTERVAL '32 minutes'
          AND taken_at < to_timestamp($3 / 1000.0) AND ($4::BIGINT IS NULL OR site_id = $4)
        WINDOW lounge AS (PARTITION BY site_id ORDER BY taken_at)
      ), movement AS (
        SELECT *, CASE WHEN waiting IS NOT NULL AND previous IS NOT NULL
                       AND gap BETWEEN INTERVAL '1 millisecond' AND INTERVAL '2 minutes'
                       THEN greatest(previous - waiting, 0) END AS drop_count
        FROM observations WHERE open
      ), pace AS (
        SELECT taken_at, wait_minutes, waiting, sum(drop_count) OVER recent AS decreases,
               sum(epoch(gap)) OVER recent / 60 AS minutes,
               count(*) FILTER (WHERE drop_count IS NULL) OVER recent AS breaks
        FROM movement
        -- Each interval belongs to its end time, so exclude the left endpoint.
        WINDOW recent AS (PARTITION BY site_id ORDER BY taken_at
          RANGE BETWEEN INTERVAL '1799999 milliseconds' PRECEDING AND CURRENT ROW)
      ), estimates AS (
        SELECT taken_at, wait_minutes, CASE WHEN waiting = 0 THEN 0
          WHEN breaks = 0 AND minutes >= 28 AND decreases >= 3 THEN waiting * minutes / decreases END AS estimate
        FROM pace
      )
      SELECT floor((epoch_ms(taken_at) - $1) / $2)::INTEGER AS bucket,
             avg(wait_minutes) AS average, max(wait_minutes) AS peak, count(wait_minutes)::INTEGER AS samples,
             avg(estimate) AS estimated, count(estimate)::INTEGER AS estimates
      FROM estimates
      WHERE taken_at >= to_timestamp($1 / 1000.0) AND (wait_minutes IS NOT NULL OR estimate IS NOT NULL)
      GROUP BY bucket ORDER BY bucket`,
      [start, step, now, site],
    );
    // Keep collection volume independent of whether an open queue reported a length or wait.
    const queues = await db.runAndReadAll(
      `
      WITH counts AS (
        SELECT floor((epoch_ms(taken_at) - $1) / $2)::INTEGER AS bucket,
               hour(taken_at AT TIME ZONE time_zone)::INTEGER AS local_hour,
               CASE WHEN open THEN waiting END AS positions
        FROM readings JOIN lounges USING (site_id)
        WHERE taken_at >= to_timestamp($1 / 1000.0) AND taken_at < to_timestamp($3 / 1000.0)
          AND ($4::BIGINT IS NULL OR site_id = $4)
      )
      SELECT bucket, local_hour, count(*)::INTEGER AS readings, count(positions)::INTEGER AS known,
             count(*) FILTER (WHERE positions = 0)::INTEGER AS empty,
             avg(positions) AS mean, max(positions) AS longest
      FROM counts GROUP BY GROUPING SETS ((bucket), (local_hour))`,
      [start, step, now, site],
    );
    const stats = queues.getRowObjectsJS();
    return Response.json(
      {
        now,
        start,
        step,
        health,
        lounges: latest.getRowObjectsJS(),
        points: history.getRowObjectsJS(),
        queues: stats.filter((row) => row.bucket !== null),
        hourly: stats.filter((row) => row.local_hour !== null),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}

export interface Dashboard {
  now: number;
  start: number;
  step: number;
  health: Record<string, Health>;
  lounges: LoungeRow[];
  points: Point[];
  queues: QueueStats[];
  hourly: QueueStats[];
}
