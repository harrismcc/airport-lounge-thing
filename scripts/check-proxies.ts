// Tests candidate HTTP proxies against the endpoints the recorder actually
// reads, over real CONNECT tunnels, and prints the working ones fastest first.
//
//   bun scripts/check-proxies.ts candidates.txt
//   bun scripts/check-proxies.ts candidates.txt --append
//   bun scripts/check-proxies.ts candidates.txt --concurrency=60
//
// --append adds the results to proxies.txt, skipping entries already there.

// The recorder gives a whole read 5 seconds, so leave it some margin.
const TIMEOUT = 4_000;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
  "x-appname": "Client 3.3.12",
  "x-apptoken": `${Date.now()}${Math.floor(Math.random() * 900 + 100)}`,
  "x-bd": "-1",
  "content-type": "application/json",
};
const TARGETS = [
  { url: "https://api.waitwhile.com/v2/public/locations/the-club-sfo", headers: { "user-agent": HEADERS["user-agent"] } },
  { url: "https://api.waitwell.us/api/409810/client/state", headers: HEADERS },
];

// Returns canonical URL -> original line, dropping blanks, comments and duplicates.
export function normalize(entries: string[]) {
  const urls = new Map<string, string>();
  for (const entry of entries) {
    const line = entry.trim();
    if (!line || line.startsWith("#") || !/^http:\/\/[^/\\?#\s]+\/?$/i.test(line)) continue;
    const url = URL.parse(line);
    if (url && url.port !== "0" && !urls.has(url.href)) urls.set(url.href, line);
  }
  return urls;
}

async function probe(proxy: string) {
  const start = performance.now();
  for (const target of TARGETS) {
    try {
      const response = await fetch(target.url, {
        headers: target.headers,
        proxy: { url: proxy, respectNoProxy: false },
        signal: AbortSignal.timeout(TIMEOUT),
      });
      await response.body?.cancel();
      if (!response.ok) return { proxy, status: response.status };
    } catch (err) {
      return { proxy, error: err instanceof Error ? err.message : String(err) };
    }
  }
  return { proxy, ms: Math.round(performance.now() - start) };
}

export async function main(args: string[]) {
  const input = args.find(arg => !arg.startsWith("--"));
  if (!input) {
    console.error("Usage: bun scripts/check-proxies.ts <candidates.txt> [--append] [--concurrency=N]");
    process.exit(1);
  }
  const append = args.includes("--append");
  const concurrency = Math.max(1, Number(args.find(arg => arg.startsWith("--concurrency="))?.slice(14)) || 50);

  const candidates = [...normalize((await Bun.file(input).text()).split("\n")).values()];
  if (!candidates.length) {
    console.error(`${input} has no HTTP proxy URLs`);
    process.exit(1);
  }

  const working: { proxy: string; ms: number }[] = [];
  let done = 0;
  let next = 0;

  async function worker() {
    for (let i = next++; i < candidates.length; i = next++) {
      const result = await probe(candidates[i]!);
      done++;
      if (result.ms === undefined) {
        console.error(`${done}/${candidates.length} ${result.proxy} failed (${result.status ?? result.error})`);
      } else {
        working.push({ proxy: result.proxy, ms: result.ms });
        console.error(`${done}/${candidates.length} ${result.proxy} works (${result.ms} ms)`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker));
  working.sort((a, b) => a.ms - b.ms);

  for (const { proxy } of working) console.log(proxy);
  console.error(`\n${working.length} of ${candidates.length} proxies work`);

  if (append && working.length) {
    const path = `${import.meta.dir}/../proxies.txt`;
    const existing = normalize((await Bun.file(path).text()).split("\n"));
    const added = working.map(({ proxy }) => proxy).filter(proxy => !existing.has(proxy));
    if (added.length) {
      await Bun.write(path, [...existing.values(), ...added].join("\n") + "\n");
    }
    console.error(`Added ${added.length} new proxies to proxies.txt`);
  }
}

if (import.meta.main) await main(process.argv.slice(2));
