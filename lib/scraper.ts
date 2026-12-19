export interface Reading {
  open?: boolean;
  full?: boolean;
  waiting?: number; // Original count for existing queries, unit varies by provider.
  waitingParties?: number;
  waitingGuests?: number;
  servingParties?: number;
  servingGuests?: number;
  waitSeconds?: number;
  waitLowerSeconds?: number;
  waitUpperSeconds?: number;
  secondsPerPosition?: number;
  waitingPartiesBySize?: Record<number, number>;
  servingPartiesBySize?: Record<number, number>;
  waitSecondsByPartySize?: Record<number, number>;
}

export interface LoungeState {
  queueClosed?: boolean;
  maxQueueSize?: number;
  openTime?: string;
  closeTime?: string;
  onlineJoinTypes?: string[];
}

export interface Snapshot {
  reading: Reading;
  state?: LoungeState;
}

export type ReadFetch = (url: string, options?: RequestInit) => Promise<Response>;

export interface Scraper {
  provider: string;
  externalId: string;
  read(request: ReadFetch): Promise<Snapshot>;
}

export interface Site {
  siteId: number;
  queueId?: number;
  name: string;
  airport: string | null;
  timeZone: string;
  scraper: Scraper;
}

export class ReadError extends Error {
  constructor(public status: number, public retryAfter: string | null = null, options?: ErrorOptions) {
    super(status ? `HTTP ${status}` : "Network failure", options);
  }
}

// Only for idempotent reads. The runner handles retry and backoff across requests.
export async function fetchReading(url: string, options: RequestInit | undefined, signal: AbortSignal, proxy?: string) {
  const response = await fetch(url, {
    ...options, signal, proxy: proxy ? { url: proxy, respectNoProxy: false } : undefined,
  }).catch(cause => {
    throw new ReadError(0, null, { cause });
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ReadError(response.status, response.headers.get("retry-after"));
  }
  return response;
}

export function validateReading(reading: Reading) {
  const fields = Object.entries(reading).filter(([, value]) => value != null);
  if (!fields.length) throw new Error("Empty queue reading");
  const count = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0;
  for (const [key, value] of fields) {
    if (key === "open" || key === "full") {
      if (typeof value === "boolean") continue;
    } else if (key.endsWith("Size")) {
      if (typeof value === "object" && !Array.isArray(value) &&
          Object.entries(value).every(([size, n]) => /^[1-9]\d*$/.test(size) && count(n))) continue;
    } else if (count(value)) continue;
    throw new Error(`Invalid queue field: ${key}`);
  }
}
