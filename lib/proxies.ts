export function proxyUrls(value: string | undefined, file: string): string[] | undefined {
  // JSON and URL parser errors can include credentials.
  const source = value === undefined ? "proxies.txt" : "SCRAPER_PROXIES";
  const invalid = new Error(`${source} must contain distinct HTTP proxy URLs`);
  let entries: unknown;
  if (value === undefined) {
    const lines = file.split("\n").map(line => line.trim()).filter(line => line && !line.startsWith("#"));
    if (!lines.length) return;
    entries = lines;
  } else {
    try {
      entries = JSON.parse(value);
    } catch {
      throw invalid;
    }
  }
  if (!Array.isArray(entries) || !entries.length) throw invalid;
  const urls = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== "string" || !/^http:\/\/[^/\\?#\s]+\/?$/i.test(entry)) throw invalid;
    const url = URL.parse(entry);
    if (!url || url.port === "0" || urls.has(url.href)) throw invalid;
    urls.add(url.href);
  }
  return [...urls];
}

interface Cooldown {
  until: number;
  minutes: number;
}

class Endpoint {
  down?: Cooldown;
  probing = false;
  // A null entry means one ambiguous failure, not yet quarantined.
  suspect = new Map<string, Cooldown | null>();

  constructor(readonly url: string, readonly id: number) {}

  quarantine(previous: Cooldown | undefined, scope: string) {
    const minutes = Math.min(60, previous ? previous.minutes * 2 : 5);
    console.warn(`Proxy #${this.id} unavailable for ${scope} for ${minutes} minutes`);
    return { minutes, until: Date.now() + minutes * 60_000 };
  }
}

export class NoProxy extends Error {
  constructor() {
    super("No eligible proxy");
  }
}

export class ProxyPool {
  private endpoints: Endpoint[];
  private preferred = new Map<string, Endpoint>();

  constructor(urls: string[]) {
    this.endpoints = urls.map((url, i) => new Endpoint(url, i + 1));
  }

  acquire(provider: string, exclude?: string) {
    const now = Date.now();
    const available = this.endpoints.filter(p => p.url !== exclude && !p.probing &&
      (p.down?.until ?? 0) <= now && (p.suspect.get(provider)?.until ?? 0) <= now);
    // Use a normal read to probe an expired quarantine before returning to the preferred route.
    const proxy = available.find(p => p.down || p.suspect.get(provider)) ??
      available.find(p => p === this.preferred.get(provider)) ?? available[0];
    if (!proxy) throw new NoProxy();
    const down = proxy.down;
    if (down) proxy.probing = true;
    this.preferred.set(provider, proxy);

    return {
      url: proxy.url,
      finish(failure?: { cause: unknown; timedOut: boolean }) {
        // Another provider may have quarantined this endpoint during the read.
        if (proxy.down !== down) return;
        proxy.probing = false;
        if (!failure) {
          proxy.down = undefined;
          proxy.suspect.delete(provider);
          return;
        }
        const { cause, timedOut } = failure;
        const code = cause instanceof Error && "code" in cause ? cause.code : undefined;
        const unreachable = code === "ECONNREFUSED" || code === "ENOTFOUND";
        const reason = timedOut ? "timeout" : code === "ERR_PROXY_TUNNEL" ? "tunnel failure" : "network failure";
        console.warn(`${provider} via proxy #${proxy.id}: ${unreachable ? code : reason}`);
        if (unreachable || down) {
          proxy.down = proxy.quarantine(down, "all providers");
        } else {
          const previous = proxy.suspect.get(provider);
          proxy.suspect.set(provider, previous === undefined ? null : proxy.quarantine(previous ?? undefined, provider));
        }
      },
    };
  }
}
