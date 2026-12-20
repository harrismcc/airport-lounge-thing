import { afterEach, expect, mock, setSystemTime, spyOn, test } from "bun:test";
import { DuckDBInstance } from "@duckdb/node-api";
import { database } from "./lib/database";
import { dashboard, type Dashboard } from "./lib/dashboard";
import { OAK } from "./lib/lounges";
import { proxyUrls } from "./lib/proxies";
import { moviik } from "./lib/moviik";
import { recorder, type Sample } from "./lib/recorder";
import { waitwell } from "./lib/waitwell";
import { waitwhile } from "./lib/waitwhile";

const oak = { ...OAK, scraper: waitwell(OAK) };
const sfo = { siteId: -1, name: "The Club SFO", airport: "SFO", timeZone: "America/Los_Angeles", scraper: waitwhile("the-club-sfo") };
const start = Date.parse("2026-12-19T22:13:00Z");
const http: { fetch: (url: string | URL | Request, init?: BunFetchRequestInit) => Promise<Response> } = globalThis;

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
        numServing: 24, numServingGuests: 45, wait: [10320, -1, 0][round],
        waitInterval: { lower: 10200, upper: 11400 }, numWaitingByPartySize: { 1: 18, 2: 13, 3: 3, 4: 5, 5: 1, 6: 0 },
        numServingByPartySize: { 2: 9 }, waitByPartySize: { 2: [10320, -1, 0][round] } });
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

test("dashboard keeps unsampled sites and separates current status from open-queue history", async () => {
  const path = `test-${crypto.randomUUID()}.duckdb`;
  setSystemTime(start);
  try {
    const save = await database(path, [oak, sfo]);
    const read = async (filter: string): Promise<Dashboard> =>
      (await dashboard(path, {}, new URLSearchParams(filter))).json();
    const samples = [0, 12, undefined, 99, 45].map((minutes, i) => {
      const takenAt = new Date(start - [4, 3, 2, 1, 361][i]! * 60000).toISOString();
      return { siteId: -1, takenAt, roundAt: takenAt, reading: {
        open: i !== 3, waitSeconds: minutes === undefined ? undefined : minutes * 60,
      } };
    });
    const [, data] = await Promise.all([save(samples), read("hours=6&site=-1")]);
    expect(data.lounges.map(row => [row.airport, row.open])).toEqual([["OAK", null], ["SFO", false]]);
    expect(data.points).toEqual([{ bucket: 71, average: 6, peak: 12, samples: 2, estimated: null, estimates: 0 }]);
    expect((await read(`site=${OAK.siteId}`)).points).toEqual([]);
    expect((await read("")).points.map(p => p.peak)).toEqual([45, 12]);
  } finally {
    await Bun.file(path).delete();
  }
});

test("queue charts distinguish missing, closed and empty readings and use each airport's local hour", async () => {
  const path = `test-${crypto.randomUUID()}.duckdb`;
  setSystemTime(start);
  try {
    const east = { ...oak, timeZone: "America/New_York" };
    const save = await database(path, [east, sfo]);
    await save([6, 0, undefined, 90, 4, 15].map((waiting, i) => {
      const takenAt = new Date(start - [1, 2, 3, 4, 6, 361][i]! * 60000).toISOString();
      return { siteId: i === 0 ? -1 : oak.siteId, takenAt, roundAt: takenAt,
        reading: { open: i !== 3, waiting } };
    }));
    const data: Dashboard = await (await dashboard(path, {}, new URLSearchParams("hours=6"))).json();
    expect(data.queues.find(q => q.bucket === 71)).toMatchObject({ readings: 4, known: 2, empty: 1, mean: 3, longest: 6 });
    expect(data.hourly.map(q => [q.local_hour, q.mean]).sort()).toEqual([[14, 6], [17, 2]]);
    const single: Dashboard = await (await dashboard(path, {}, new URLSearchParams("hours=6&site=-1"))).json();
    expect(single.queues.map(q => q.mean)).toEqual([6]);
  } finally {
    await Bun.file(path).delete();
  }
});

test("queue estimates use each lounge's decreases across the chart boundary and stop after a gap", async () => {
  const path = `test-${crypto.randomUUID()}.duckdb`;
  setSystemTime(start);
  try {
    const save = await database(path, [oak, sfo]);
    const rows: Sample[] = [];
    for (let minute = -30; minute <= 5; minute++) {
      const takenAt = new Date(start + (minute - 360) * 60000).toISOString();
      // 12 → 9 → 15 → 8: ten visible departures in 30 minutes, not four.
      const waiting = minute < -20 ? 12 : minute < -10 ? 9 : minute < 0 ? 15 : 8;
      if (minute <= 0 || minute === 5) rows.push({ siteId: -1, takenAt, roundAt: takenAt,
        reading: { open: true, waiting, waitSeconds: minute === 5 ? 600 : undefined } });
      rows.push({ siteId: OAK.siteId, takenAt, roundAt: takenAt,
        reading: { open: true, waiting: minute === 5 ? 0 : 6, waitSeconds: 240 } });
    }
    await save(rows);
    const data: Dashboard = await (await dashboard(path, {}, new URLSearchParams("hours=6"))).json();
    expect(data.points).toEqual([
      { bucket: 0, average: 4, peak: 4, samples: 5, estimated: 24, estimates: 1 },
      { bucket: 1, average: 7, peak: 10, samples: 2, estimated: 0, estimates: 1 },
    ]);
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
    if (minute === 1) {
      expect(run.health.waitwell).toMatchObject({ pausedUntil: start + 120000, errors: { 2: "HTTP 429" } });
      expect(run.health.waitwhile?.errors).toEqual({});
    }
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

test("an inactive WaitWell location records as closed instead of failing", async () => {
  const saved: Sample[] = [];
  spyOn(http, "fetch").mockImplementation(async () =>
    Response.json({ success: 1, data: { Location: { Inactive: 1 }, Queues: [], JoinServiceTypes: [] } }));
  await recorder([oak], async rows => { saved.push(...rows); })();
  expect(saved.map(r => r.reading)).toEqual([{ open: false }]);
});

test("a Moviik club logs in with its key and counts omitted and priority waits", async () => {
  const saved: Sample[] = [];
  spyOn(http, "fetch").mockImplementation(async (url, init) => {
    if (String(url).endsWith("/login")) {
      return JSON.parse(String(init?.body)).connection_key === "74A3F1"
        ? Response.json({ jwt_token: "jwt" }) : new Response(null, { status: 401 });
    }
    if (new Headers(init?.headers).get("authorization") !== "Bearer jwt") return new Response(null, { status: 401 });
    return Response.json([
      { service: { status: "active" }, waiting_count: 3, priority_waiting_count: 2, stats: { waiting_time_average: 754.6 } },
      { service: { status: "inactive" }, stats: { waiting_time_average: 0 } }, // empty line: no waiting_count
    ]);
  });
  const tpa = { siteId: -57, name: "Delta Sky Club TPA", airport: "TPA", timeZone: "America/New_York", scraper: moviik("74A3F1") };
  await recorder([tpa], async rows => { saved.push(...rows); })();
  expect(saved.map(r => r.reading)).toEqual([{ open: true, waiting: 5, waitSeconds: 755 }]);
});

test("proxy file preserves order and environment configuration replaces it", () => {
  const file = " # pool\r\n http://one:8080 \r\n\nhttp://two:3128\n";
  expect(proxyUrls(undefined, "# empty\n")).toBeUndefined();
  expect(proxyUrls(undefined, file)).toEqual(["http://one:8080/", "http://two:3128/"]);
  expect(proxyUrls('["http://user:pass@localhost:8080"]', file)).toEqual(["http://user:pass@localhost:8080/"]);
  expect(() => proxyUrls(undefined, file + "invalid")).toThrow(/proxies.txt/);
});

test("invalid or duplicate proxies fail startup without printing credentials", () => {
  for (const value of ['["http://user:pass@', '[]', '["https://user:pass@host"]', '["http://a", "http://A:80/"]']) {
    expect(() => proxyUrls(value, "http://one")).toThrow(/^SCRAPER_PROXIES [^:]+$/);
  }
});

const a = "http://a.invalid/";
const b = "http://b.invalid/";

test("a CONNECT 403 fails over once, but an origin 429 pauses the provider", async () => {
  const connects: string[] = [];
  const blocked = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    data(socket, data) {
      connects.push(data.toString().split("\r\n")[0]!);
      socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");
    },
  } });
  try {
    const first = `http://127.0.0.1:${blocked.port}`;
    const realFetch = fetch;
    const requests = spyOn(http, "fetch").mockImplementation(async (url, init) => {
      if (typeof init?.proxy === "object" && "url" in init.proxy && init.proxy.url === first) return realFetch(url, init);
      return waitwellResponse(true, 7);
    });
    const saved: number[] = [];
    const run = recorder([oak], async rows => { saved.push(...rows.map(r => r.reading.waiting!)); }, [first, b]);
    setSystemTime(start);
    await run();
    requests.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "120" } }));
    for (const minute of [1, 2, 3]) {
      setSystemTime(start + minute * 60_000);
      await run();
    }
    expect(connects).toEqual(["CONNECT api.waitwell.us:443 HTTP/1.1"]);
    expect(requests.mock.calls.map(([, init]) => init?.proxy)).toEqual(
      [first, b, b, b].map(url => ({ url, respectNoProxy: false })));
    expect(saved).toEqual([7, 7]);
  } finally {
    blocked.stop(true);
  }
});

test("a down pool never goes direct and only one provider probes after cooldown", async () => {
  const error = Object.assign(new Error("private proxy URL"), { code: "ECONNREFUSED" });
  const logs = spyOn(console, "error").mockImplementation(() => {});
  const requests = spyOn(http, "fetch").mockRejectedValue(error);
  const saved: number[] = [];
  const run = recorder([oak, sfo], async rows => { saved.push(...rows.map(r => r.siteId)); }, [a]);
  for (const minute of [0, 4, 5, 14]) {
    setSystemTime(start + minute * 60_000);
    await run();
  }
  expect(requests).toHaveBeenCalledTimes(3);
  expect(JSON.stringify(logs.mock.calls)).not.toContain("private proxy URL");
  requests.mockImplementation(async url => String(url).includes("waitwell") ? waitwellResponse(true, 1) : Response.json({ numWaiting: 3 }));
  for (const minute of [15, 16]) {
    setSystemTime(start + minute * 60_000);
    await run();
  }
  expect(saved.sort()).toEqual([-1, OAK.siteId, OAK.siteId]);
  expect(requests.mock.calls.every(([, init]) => !!init?.proxy)).toBe(true);
});

test("two ambiguous failures quarantine only the affected provider, including on the last attempt", async () => {
  const requests = spyOn(http, "fetch").mockImplementation(async url => {
    if (String(url).includes("waitwell")) throw new Error("connection reset");
    return Response.json({ numWaiting: 3 });
  });
  const run = recorder([oak, sfo], async () => {}, [a, b]);
  for (const minute of [0, 1, 2, 5, 6]) {
    setSystemTime(start + minute * 60_000);
    await run();
  }
  const attempts = requests.mock.calls.filter(([url]) => String(url).includes("waitwell"));
  expect(attempts.map(([, init]) => init?.proxy)).toEqual([a, b, b, a, a, b].map(url => ({ url, respectNoProxy: false })));
  expect(requests.mock.calls.length - attempts.length).toBe(5);
});
