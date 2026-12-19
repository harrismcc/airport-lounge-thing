import { NoProxy, ProxyPool } from "./proxies";
import { fetchReading, ReadError, validateReading, type Site, type Snapshot } from "./scraper";

const MINUTE = 60_000;
const TIMEOUT = 5_000;

export interface Sample extends Snapshot {
  siteId: number;
  takenAt: string;
  roundAt: string;
}

function closedDelay(timeZone: string, openTime?: string) {
  if (!openTime) return 15;
  const [h, m] = new Date().toLocaleTimeString("en-GB", { timeZone, hour12: false }).split(":").map(Number);
  const [oh, om] = openTime.split(":").map(Number);
  const untilOpen = (oh! * 60 + om! - (h! * 60 + m!) + 1440) % 1440;
  return Math.min(15, Math.max(1, untilOpen - 5));
}

function retryDelay(header: string | null, fallback: number) {
  if (!header) return fallback;
  const ms = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  return ms >= 0 ? ms : fallback;
}

async function sample(site: Site, start: number, pool?: ProxyPool): Promise<Sample> {
  let exclude: string | undefined;
  for (let attempt = 0; ; attempt++) {
    const proxy = pool?.acquire(site.scraper.provider, exclude);
    const takenAt = new Date().toISOString();
    const signal = AbortSignal.timeout(TIMEOUT);
    try {
      const snapshot = await site.scraper.read((url, init) => fetchReading(url, init, signal, proxy?.url));
      validateReading(snapshot.reading);
      proxy?.finish();
      return { ...snapshot, siteId: site.siteId, takenAt, roundAt: new Date(start).toISOString() };
    } catch (err) {
      const network = err instanceof ReadError ? !err.status : signal.aborted;
      if (proxy && network) {
        proxy.finish({ cause: err instanceof ReadError ? err.cause : err, timedOut: signal.aborted });
        exclude = proxy.url;
      } else {
        // Even an invalid reading or an origin HTTP error proves the route worked.
        proxy?.finish();
      }
      const transient = network || (err instanceof ReadError && [500, 502, 503, 504].includes(err.status));
      if (attempt || !transient) throw err;
      const delay = 250 + Math.random() * 500;
      if (Date.now() + delay + TIMEOUT >= start + MINUTE) throw err;
      await Bun.sleep(delay);
    }
  }
}

// Each provider has its own sequential queue and cooldown. Different providers run concurrently.
function providerPoller(sites: Site[], pool?: ProxyPool) {
  const nextPoll = new Map<number, number>();
  let pausedUntil = 0;
  let backoff = 5 * MINUTE;
  return async (start: number) => {
    const samples: Sample[] = [];
    if (start < pausedUntil) return samples;
    for (const site of sites) {
      if (start < (nextPoll.get(site.siteId) ?? 0)) continue;
      try {
        const result = await sample(site, start, pool);
        samples.push(result);
        if (result.reading.open === false) {
          const minutes = closedDelay(site.timeZone, result.state?.openTime);
          nextPoll.set(site.siteId, Math.floor(start / MINUTE) * MINUTE + minutes * MINUTE);
        } else nextPoll.delete(site.siteId);
      } catch (err) {
        console.error(new Date().toISOString(), `${site.name} failed:`, pool && err instanceof Error ? err.message : err);
        if (err instanceof NoProxy) return samples;
        if (err instanceof ReadError && (err.status === 403 || err.status === 429)) {
          pausedUntil = Date.now() + retryDelay(err.retryAfter, backoff);
          backoff = Math.min(backoff * 2, 60 * MINUTE);
          console.warn(`Pausing ${site.scraper.provider} until ${new Date(pausedUntil).toISOString()}`);
          return samples;
        }
      }
    }
    if (samples.length) backoff = 5 * MINUTE;
    return samples;
  };
}

export function recorder(sites: Site[], save: (samples: Sample[]) => Promise<void>, proxies?: string[]) {
  const pool = proxies && new ProxyPool(proxies);
  const groups = Map.groupBy(sites, site => site.scraper.provider);
  // Serialize file access, but let a healthy provider keep sampling across slow rounds.
  let writer = Promise.resolve();
  const pollers = Array.from(groups.values(), group => {
    const poll = providerPoller(group, pool);
    let running = false;
    return async (start: number) => {
      if (running) return;
      running = true;
      try {
        const samples = await poll(start);
        if (!samples.length) return;
        const write = () => save(samples);
        writer = writer.then(write, write);
        await writer;
      } finally {
        running = false;
      }
    };
  });
  return async () => {
    const start = Date.now();
    await Promise.all(pollers.map(poll => poll(start)));
  };
}
