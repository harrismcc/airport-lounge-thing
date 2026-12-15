// Records every lounge's WaitWell queue every minute into DuckDB for analysis.
import { DuckDBInstance, type DuckDBConnection, type DuckDBValue } from "@duckdb/node-api";
import { LOUNGES, OAK, type Lounge } from "./lib/lounges";
import { getSiteState, WaitWellError } from "./lib/waitwell";

const DB_PATH = process.env.DB_PATH ?? "lounges.duckdb";

// DuckDB lets only one process open a file for writing, so open it per reading
// to leave it free for queries (e.g. the duckdb CLI) between readings.
async function withDb<T>(fn: (db: DuckDBConnection) => Promise<T>): Promise<T> {
  const instance = await DuckDBInstance.create(DB_PATH);
  const db = await instance.connect();
  try {
    return await fn(db);
  } finally {
    db.closeSync();
    instance.closeSync();
  }
}

// Latest stored state JSON per site, so a state row is written only when it changes.
const lastState = new Map<number, string>();

// The client/state fields worth tracking, plus the full response with the fields that change on
// every call removed, so it only differs when the lounge's config actually changes.
function stateRow(lounge: Lounge, data: any, takenAt: string): DuckDBValue[] {
  delete data.Location.key; // new on every call
  for (const q of data.Queues) {
    delete q.MinsTillQueueClosed; // count down every minute
    delete q.MinsTillLocationClosed;
    delete q.NumberWaiting; // live queue values, recorded in readings instead
    delete q.CurrentWaitTime;
    delete q.TimePerPositionEstimate;
    q.QueueHours = Object.values(q.QueueHours ?? {}); // keyed by today's date; a new day alone isn't a change
  }
  const queue = data.Queues.find((q: any) => q.id === lounge.queueId);
  const hours = queue?.QueueHours[0];
  const joinTypes = data.JoinServiceTypes.filter(
    (t: any) => t.Queue_id === lounge.queueId && t.Enabled && t.AllowOnlineJoin && !t.Hidden,
  ).map((t: any) => t.Name);
  return [
    takenAt,
    lounge.siteId,
    queue ? Boolean(queue.QueueOpen) : null,
    queue ? queue.QueueClosed === 1 : null,
    queue?.MaxQueueSize ?? null,
    hours?.OpenTime ?? null,
    hours?.CloseTime ?? null,
    JSON.stringify(joinTypes), // a JSON string, since DuckDB can't bind an empty list without a type
    JSON.stringify(data),
  ];
}

// When to next poll each lounge (ms). Closed lounges report frozen numbers, so they're polled every
// 15 minutes, and every minute from 5 minutes before today's opening time.
const nextPoll = new Map<number, number>();
const MINUTE = 60_000;

function minutesUntilOpen(lounge: Lounge, openTime: string | null): number | null {
  if (!openTime) return null;
  const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone: lounge.timeZone, hour12: false }).split(":").map(Number);
  const [oh, om] = openTime.split(":").map(Number);
  return (oh! * 60 + om! - (h! * 60 + m!) + 1440) % 1440;
}

// A 403 or 429 means WaitWell is blocking or throttling this IP, so stop all requests for a while
// instead of retrying every lounge every minute.
let pausedUntil = 0;
let backoff = 5 * MINUTE;

const READING_SQL =
  "INSERT INTO readings (round_at, taken_at, site_id, open, waiting, wait_minutes, message, seconds_per_position) VALUES ($1::TIMESTAMPTZ, $2::TIMESTAMPTZ, $3, $4, $5, $6, $7, $8)";
const STATE_SQL =
  "INSERT INTO lounge_state_changes VALUES ($1::TIMESTAMPTZ, $2, $3, $4, $5, $6, $7, from_json($8, '[\"VARCHAR\"]'), $9)";

async function takeReadings() {
  if (Date.now() < pausedUntil) return;
  // Shared by every lounge in this round, so cross-lounge comparisons line up exactly.
  const roundAt = new Date().toISOString();
  const rows: DuckDBValue[][] = [];
  const stateRows: DuckDBValue[][] = [];
  let polled = 0;
  let skipped = 0;
  // One lounge at a time so WaitWell doesn't see a burst of requests.
  for (const lounge of LOUNGES) {
    if (Date.now() < (nextPoll.get(lounge.siteId) ?? 0)) {
      skipped++;
      continue;
    }
    polled++;
    const takenAt = new Date().toISOString();
    try {
      // client/state carries both the live queue and the config, so it's the only call per lounge.
      const data = await getSiteState(lounge);
      const q = data.Queues.find((q: any) => q.id === lounge.queueId);
      if (!q) throw new Error(`queue ${lounge.queueId} missing from client/state`);
      const reading = {
        open: q.QueueOpen,
        waiting: q.NumberWaiting,
        waitMinutes: q.CurrentWaitTime == null ? undefined : Math.round(q.CurrentWaitTime / 60), // seconds here
        secondsPerPosition: q.TimePerPositionEstimate,
      };
      const missing = Object.entries(reading).filter(([, v]) => v == null).map(([k]) => k);
      if (missing.length) console.warn(takenAt, `${lounge.name} reading is missing ${missing.join(", ")}`);
      rows.push([
        roundAt, takenAt, lounge.siteId, reading.open ?? null, reading.waiting ?? null,
        reading.waitMinutes ?? null, null, reading.secondsPerPosition ?? null,
      ]);
      // Same timestamp as the reading, so the reading joins to the state it was taken under.
      const row = stateRow(lounge, data, takenAt);
      const json = row.at(-1) as string;
      if (lastState.get(lounge.siteId) !== json) {
        stateRows.push(row);
        lastState.set(lounge.siteId, json);
      }
      if (!q.QueueOpen) {
        const untilOpen = minutesUntilOpen(lounge, row[5] as string | null);
        const wait = untilOpen == null ? 15 : Math.min(15, Math.max(1, untilOpen - 5));
        nextPoll.set(lounge.siteId, Date.now() + wait * MINUTE - 5_000);
      } else nextPoll.delete(lounge.siteId);
    } catch (err) {
      console.error(takenAt, `${lounge.name} failed:`, err);
      if (err instanceof WaitWellError && (err.status === 403 || err.status === 429)) {
        pausedUntil = Date.now() + backoff;
        console.error(`WaitWell returned ${err.status}; pausing all requests for ${backoff / MINUTE} min`);
        backoff = Math.min(backoff * 2, 60 * MINUTE);
        break;
      }
    }
  }
  if (rows.length) backoff = 5 * MINUTE;
  // Each row is written on its own, so one bad lounge can't keep the others from being saved.
  let saved = 0;
  await withDb(async (db) => {
    for (const [sql, batch] of [[READING_SQL, rows], [STATE_SQL, stateRows]] as const) {
      for (const row of batch) {
        try {
          await db.run(sql, row);
          if (batch === rows) saved++;
        } catch (err) {
          console.error(new Date().toISOString(), `insert failed for site ${batch === rows ? row[2] : row[1]}:`, err, row);
        }
      }
    }
  });
  console.log(
    `${new Date().toISOString()} recorded ${saved}/${polled} lounges polled (${skipped} closed and skipped), ${stateRows.length} state changes`,
  );
}

await withDb(async (db) => {
  await db.run(`CREATE TABLE IF NOT EXISTS readings (
    taken_at TIMESTAMPTZ NOT NULL,
    open BOOLEAN,
    waiting INTEGER,
    wait_minutes INTEGER,
    message VARCHAR -- locationstatus's text; null since readings come from client/state only
  )`);
  // Readings from before multi-lounge support are all OAK.
  await db.run(`ALTER TABLE readings ADD COLUMN IF NOT EXISTS site_id INTEGER DEFAULT ${OAK.siteId}`);
  // Older readings were taken one per round, so their own time is their round time.
  await db.run("ALTER TABLE readings ADD COLUMN IF NOT EXISTS round_at TIMESTAMPTZ");
  await db.run("UPDATE readings SET round_at = taken_at WHERE round_at IS NULL");
  // WaitWell's per-person wait estimate (client/state TimePerPositionEstimate); it varies by lounge, likely from recent throughput.
  await db.run("ALTER TABLE readings ADD COLUMN IF NOT EXISTS seconds_per_position INTEGER");
  await db.run(`CREATE OR REPLACE TABLE lounges (
    site_id INTEGER PRIMARY KEY,
    queue_id INTEGER,
    airport VARCHAR,
    name VARCHAR,
    time_zone VARCHAR
  )`);
  for (const l of LOUNGES) {
    await db.run("INSERT INTO lounges VALUES ($1, $2, $3, $4, $5)", [l.siteId, l.queueId, l.airport, l.name, l.timeZone]);
  }
  // One row per lounge each time its config changes; changed_at is the first reading that saw it.
  await db.run(`CREATE TABLE IF NOT EXISTS lounge_state_changes (
    changed_at TIMESTAMPTZ NOT NULL,
    site_id INTEGER NOT NULL,
    queue_open BOOLEAN,
    queue_closed BOOLEAN,
    max_queue_size INTEGER,
    open_time VARCHAR,
    close_time VARCHAR,
    online_join_types VARCHAR[],
    state JSON
  )`);
  const latest = await db.runAndReadAll(
    "SELECT site_id, arg_max(state, changed_at)::VARCHAR AS state FROM lounge_state_changes GROUP BY site_id",
  );
  for (const [siteId, state] of latest.getRows()) {
    lastState.set(Number(siteId), JSON.stringify(JSON.parse(String(state))));
  }
  // Local time is derived at query time so DST is handled and a corrected time zone fixes all history.
  await db.run(`CREATE OR REPLACE VIEW readings_local AS
    SELECT r.*, l.airport, l.name, l.time_zone,
      r.taken_at AT TIME ZONE l.time_zone AS local_time,
      hour(local_time) AS local_hour,
      isodow(local_time) AS local_dow, -- 1 = Monday, 7 = Sunday
      s.queue_closed, s.online_join_types
    FROM readings r JOIN lounges l USING (site_id)
    ASOF LEFT JOIN lounge_state_changes s ON s.site_id = r.site_id AND r.taken_at >= s.changed_at`);
});

// Log failed runs and keep going; Bun.cron exits the process on an unhandled rejection otherwise.
const safeReadings = () => takeReadings().catch((err) => console.error(new Date().toISOString(), "readings failed:", err));

// As a container's PID 1, Bun ignores SIGTERM unless it has a handler, so `docker stop` would hang until killed.
process.on("SIGTERM", () => process.exit(0));

await safeReadings();
Bun.cron("* * * * *", safeReadings);
console.log(`Recording ${LOUNGES.length} lounges every minute to ${DB_PATH}`);
