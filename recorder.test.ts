import { afterEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { database } from "./lib/database";
import { OAK } from "./lib/lounges";
import { recorder, type Sample } from "./lib/recorder";
import { waitwell } from "./lib/waitwell";
import { waitwhile } from "./lib/waitwhile";

const oak = { ...OAK, scraper: waitwell(OAK) };
const sfo = { siteId: -1, name: "The Club SFO", airport: "SFO", timeZone: "America/Los_Angeles", scraper: waitwhile("the-club-sfo") };
const start = Date.parse("2026-12-19T22:13:00Z");
const http: { fetch: (url: string | URL | Request, init?: RequestInit) => Promise<Response> } = globalThis;

afterEach(() => {
  mock.restore();
  setSystemTime();
});

function waitwellResponse(open: boolean | number, count: number) {
  return Response.json({ success: true, data: {
    Queues: [{ id: OAK.queueId, QueueOpen: open, QueueClosed: 0, NumberWaiting: count,
      CurrentWaitTime: 91, TimePerPositionEstimate: 17 }],
    JoinServiceTypes: [{ Queue_id: OAK.queueId, Name: "Pass", Enabled: true, AllowOnlineJoin: true }],
  } });
}

test("legacy history, both providers and typed size buckets survive restart", async () => {
  const path = `test-${crypto.randomUUID()}.duckdb`;
  async function query(sql: string) {
    const instance = await DuckDBInstance.create(path);
    const db = await instance.connect();
    try {
      return (await db.runAndReadAll(sql)).getRows();
    } finally {
      db.closeSync();
      instance.closeSync();
    }
  }
  try {
    await query(`CREATE TABLE readings AS SELECT '2025-01-01 12:00:00+00'::TIMESTAMPTZ taken_at,
      true AS open, 8 AS waiting, 7 AS wait_minutes, 'legacy' AS message`);
    let round = 0;
    spyOn(http, "fetch").mockImplementation(async url => {
      if (String(url).includes("waitwell.us")) return waitwellResponse(true, 4 + round);
      return Response.json({ isWaitlistOpen: true, isWaitlistFull: false, numWaiting: 40, numWaitingGuests: 78,
        numServing: 24, numServingGuests: 45, wait: [10320, null, 0][round],
        waitInterval: { lower: 10200, upper: 11400 }, numWaitingByPartySize: { 1: 18, 2: 13, 3: 3, 4: 5, 5: 1, 6: 0 },
        numServingByPartySize: { 2: 9 }, waitByPartySize: { 2: 10320 } });
    });
    const sites = [oak, sfo];
    for (; round < 3; round++) {
      setSystemTime(start + round * 60_000);
      await recorder(sites, await database(path, sites))();
    }
    expect(await query(`SELECT airport, waiting, wait_minutes, round_at = taken_at, waiting_guests
      FROM readings_local WHERE message = 'legacy'`)).toEqual([["OAK", 8, 7, true, null]]);
    expect(await query(`SELECT local_hour, waiting_parties, waiting_guests, serving_parties, serving_guests,
      wait_lower_seconds, wait_upper_seconds, waiting_parties_by_size[2], waiting_parties_by_size[6],
      serving_parties_by_size[2], wait_seconds_by_party_size[2], queue_full, seconds_per_position
      FROM readings_local WHERE provider = 'waitwhile' ORDER BY taken_at LIMIT 1`))
      .toEqual([[14n, 40, 78, 24, 45, 10200, 11400, 13, 0, 9, 10320, false, null]]);
    expect(await query("SELECT wait_minutes FROM readings_local WHERE airport = 'SFO' ORDER BY taken_at"))
      .toEqual([[172], [null], [0]]);
    expect(await query(`SELECT count(*), max(waiting), max(wait_minutes), max(online_join_types[1]), max(waiting_guests)
      FROM readings_local WHERE provider = 'waitwell' AND message IS NULL`)).toEqual([[3n, 6, 2, "Pass", null]]);
    expect(await query("SELECT count(*) FROM lounge_state_changes")).toEqual([[1n]]);
  } finally {
    await Bun.file(path).delete();
  }
});

test("throttling one provider preserves earlier samples and honors Retry-After", async () => {
  const second = { ...oak, siteId: 2, scraper: waitwell({ ...OAK, siteId: 2 }) };
  const saved: Sample[] = [];
  const run = recorder([oak, second, sfo], async rows => { saved.push(...rows); });
  spyOn(http, "fetch").mockImplementation(async url => {
    if (String(url).includes("/api/2/")) return new Response(null, { status: 429, headers: { "Retry-After": "120" } });
    if (String(url).includes("waitwell.us")) return waitwellResponse(true, 0);
    return Response.json({ isWaitlistOpen: true, isWaitlistFull: true });
  });
  for (const minute of [0, 1, 2]) {
    setSystemTime(start + minute * 60_000);
    await run();
  }
  const rounds = Map.groupBy(saved, sample => sample.roundAt);
  expect(Array.from(rounds.values(), rows => rows.map(r => r.siteId).sort())).toEqual([[-1, OAK.siteId], [-1], [-1, OAK.siteId]]);
});

test("a slow provider does not block another provider's next round", async () => {
  const slow = Promise.withResolvers<Response>();
  const firstSave = Promise.withResolvers<void>();
  const saved: number[] = [];
  const requests = spyOn(http, "fetch").mockImplementation(async url =>
    String(url).includes("waitwell.us") ? slow.promise : Response.json({ numWaiting: 0 }));
  const run = recorder([oak, sfo], async rows => {
    saved.push(...rows.map(row => row.siteId));
    firstSave.resolve();
  });
  const first = run();
  await firstSave.promise;
  await Bun.sleep(0);
  await run();
  slow.resolve(waitwellResponse(true, 5));
  await first;
  expect(requests).toHaveBeenCalledTimes(3);
  expect(saved).toEqual([-1, -1, OAK.siteId]);
});

test("a transient failure retries once, then numeric closed status slows polling", async () => {
  const saved: Sample[] = [];
  const run = recorder([oak], async rows => { saved.push(...rows); });
  const requests = spyOn(http, "fetch").mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockImplementation(async () => waitwellResponse(0, 21));
  for (const minute of [0, 1, 14, 15]) {
    setSystemTime(start + minute * 60_000);
    await run();
  }
  expect(requests).toHaveBeenCalledTimes(3);
  expect(saved.map(r => [r.roundAt, r.reading.open])).toEqual([
    ["2026-12-19T22:13:00.000Z", false], ["2026-12-19T22:28:00.000Z", false],
  ]);
});
