import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";
import { OAK } from "./lounges";
import type { Sample } from "./recorder";
import type { Site } from "./scraper";

// Dashboard queries and batches must never open independent instances concurrently.
let pending = Promise.resolve();
export function withDb<T>(path: string, fn: (db: DuckDBConnection) => Promise<T>) {
  const result = pending.then(() => run(path, fn));
  pending = result.then(() => {}, () => {});
  return result;
}

// Leave the file available to the DuckDB CLI between batches.
async function run<T>(path: string, fn: (db: DuckDBConnection) => Promise<T>) {
  const instance = await DuckDBInstance.create(path);
  const db = await instance.connect();
  try {
    return await fn(db);
  } finally {
    db.closeSync();
    instance.closeSync();
  }
}

async function initialize(db: DuckDBConnection, sites: Site[]) {
  await db.run(`CREATE TABLE IF NOT EXISTS readings (
    taken_at TIMESTAMPTZ NOT NULL, open BOOLEAN, waiting INTEGER, wait_minutes INTEGER, message VARCHAR
  )`);
  // All readings before multi-lounge support were OAK, one per round.
  await db.run(`ALTER TABLE readings ADD COLUMN IF NOT EXISTS site_id INTEGER DEFAULT ${OAK.siteId}`);
  await db.run("ALTER TABLE readings ADD COLUMN IF NOT EXISTS round_at TIMESTAMPTZ");
  await db.run("UPDATE readings SET round_at = taken_at WHERE round_at IS NULL");
  for (const column of [
    "seconds_per_position INTEGER", "queue_full BOOLEAN", "waiting_parties INTEGER", "waiting_guests INTEGER",
    "serving_parties INTEGER", "serving_guests INTEGER", "wait_seconds INTEGER", "wait_lower_seconds INTEGER",
    "wait_upper_seconds INTEGER", "waiting_parties_by_size MAP(INTEGER, INTEGER)",
    "serving_parties_by_size MAP(INTEGER, INTEGER)", "wait_seconds_by_party_size MAP(INTEGER, INTEGER)",
  ]) await db.run(`ALTER TABLE readings ADD COLUMN IF NOT EXISTS ${column}`);

  await db.run(`CREATE OR REPLACE TABLE lounges (
    site_id INTEGER PRIMARY KEY, queue_id INTEGER, airport VARCHAR, name VARCHAR, time_zone VARCHAR,
    provider VARCHAR, external_id VARCHAR
  )`);
  for (const site of sites) {
    await db.run("INSERT INTO lounges VALUES ($1, $2, $3, $4, $5, $6, $7)", [
      site.siteId, site.queueId ?? null, site.airport, site.name, site.timeZone, site.scraper.provider, site.scraper.externalId,
    ]);
  }
  await db.run(`CREATE TABLE IF NOT EXISTS lounge_state_changes (
    changed_at TIMESTAMPTZ NOT NULL, site_id INTEGER NOT NULL, queue_open BOOLEAN, queue_closed BOOLEAN,
    max_queue_size INTEGER, open_time VARCHAR, close_time VARCHAR, online_join_types VARCHAR[], state JSON
  )`);
  await db.run(`CREATE OR REPLACE VIEW readings_local AS
    SELECT r.*, l.airport, l.name, l.time_zone, l.provider, l.external_id,
      r.taken_at AT TIME ZONE l.time_zone AS local_time,
      hour(local_time) AS local_hour,
      isodow(local_time) AS local_dow,
      s.queue_closed, s.online_join_types
    FROM readings r JOIN lounges l USING (site_id)
    ASOF LEFT JOIN lounge_state_changes s ON s.site_id = r.site_id AND r.taken_at >= s.changed_at`);
}

const insertReading = `INSERT INTO readings (
  round_at, taken_at, site_id, open, waiting, wait_minutes, seconds_per_position, queue_full,
  waiting_parties, waiting_guests, serving_parties, serving_guests, wait_seconds, wait_lower_seconds,
  wait_upper_seconds, waiting_parties_by_size, serving_parties_by_size, wait_seconds_by_party_size
) VALUES ($1::TIMESTAMPTZ, $2::TIMESTAMPTZ, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
  $16::JSON::MAP(INTEGER, INTEGER), $17::JSON::MAP(INTEGER, INTEGER), $18::JSON::MAP(INTEGER, INTEGER))`;

export async function database(path: string, sites: Site[]) {
  const lastState = new Map<number, string>();
  await withDb(path, async db => {
    await initialize(db, sites);
    const latest = await db.runAndReadAll(
      "SELECT site_id, arg_max(state, changed_at)::VARCHAR FROM lounge_state_changes GROUP BY site_id",
    );
    for (const [siteId, state] of latest.getRows()) lastState.set(Number(siteId), String(state));
  });

  return (samples: Sample[]) => withDb(path, async db => {
    let saved = 0;
    let changes = 0;
    for (const { siteId, takenAt, roundAt, reading: r, state } of samples) {
      try {
        await db.run(insertReading, [
          roundAt, takenAt, siteId, r.open ?? null, r.waiting ?? null,
          r.waitSeconds == null ? null : Math.round(r.waitSeconds / 60), r.secondsPerPosition ?? null, r.full ?? null,
          r.waitingParties ?? null, r.waitingGuests ?? null, r.servingParties ?? null, r.servingGuests ?? null,
          r.waitSeconds ?? null, r.waitLowerSeconds ?? null, r.waitUpperSeconds ?? null,
          JSON.stringify(r.waitingPartiesBySize) ?? null, JSON.stringify(r.servingPartiesBySize) ?? null,
          JSON.stringify(r.waitSecondsByPartySize) ?? null,
        ]);
        saved++;
        if (!state) continue;
        const json = JSON.stringify({ open: r.open, ...state });
        if (lastState.get(siteId) === json) continue;
        await db.run(`INSERT INTO lounge_state_changes VALUES (
          $1::TIMESTAMPTZ, $2, $3, $4, $5, $6, $7, $8::JSON::VARCHAR[], $9)`, [
          takenAt, siteId, r.open ?? null, state.queueClosed ?? null, state.maxQueueSize ?? null,
          state.openTime ?? null, state.closeTime ?? null, JSON.stringify(state.onlineJoinTypes) ?? null, json,
        ]);
        lastState.set(siteId, json);
        changes++;
      } catch (err) {
        console.error(takenAt, `insert failed for site ${siteId}:`, err);
      }
    }
    console.log(`${new Date().toISOString()} recorded ${saved}/${samples.length} readings, ${changes} state changes`);
    if (saved !== samples.length) throw new Error("Incomplete reading batch");
  });
}
