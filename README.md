# airport-lounge-thing

Records airport lounge queues in DuckDB every minute. Tracks 32 WaitWell locations (Escape Lounges and Plaza Premium at MCO), 56 Waitwhile lounges (The Club, Alaska, Capital One, Plaza Premium, No1, Delta Sky Club entry at PHX, PBI and BOS A6, and a few independents), and the Delta Sky Club entry queue at TPA on Moviik. Waitwhile lounges use aggregate location status and need no visitor link.

## Run it

You need Docker. The image is public, so there's nothing to clone or log in to:

```bash
docker run -d --name lounge-recorder --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v lounge-data:/data ghcr.io/harrismcc/airport-lounge-thing:latest
```

It takes a reading of every lounge right away, then once a minute (closed lounges every 15 minutes, and every minute from 5 minutes before opening), and keeps running (and restarts after a crash or reboot) until you stop it. The database lives in the `lounge-data` volume, so it survives restarts and upgrades.

| To | Run |
| --- | --- |
| Watch it work | `docker logs -f lounge-recorder` |
| Copy the database out to analyze | `docker cp lounge-recorder:/data/lounges.duckdb .` |
| Stop it | `docker stop lounge-recorder` |
| Upgrade to the latest image | `docker pull ghcr.io/harrismcc/airport-lounge-thing:latest && docker rm -f lounge-recorder`, then the `docker run` command above |

Every push to `main` publishes a new `latest` image (amd64 and arm64).

### With Docker Compose

From a clone of this repo, `compose.yaml` runs the same image with a `data` volume:

```bash
docker compose pull && docker compose up -d
docker compose logs -f
docker compose cp recorder:/data/lounges.duckdb .
```

Use `docker compose up -d --build` to build the image from your checkout instead.

### Without Docker

With [Bun](https://bun.com) installed:

```bash
bun install
bun run dev   # build the dashboard and start recording; set DB_PATH to change lounges.duckdb
```

### Dashboard

Open http://localhost:3000 after starting the app. The dashboard and its read-only API have no login. Keep them on a trusted network. The Bun server serves the TanStack Start build and shares DuckDB access with the recorder. Run `bun run build` after frontend changes, then `bun run start` to serve the build, or `bun index.ts` for recording alone. Set `PORT` to change the Bun server port.

The dashboard refreshes every 30 seconds. Search by airport, lounge or provider, sort by wait, or click a lounge name to chart its history. Timelines use the browser's time zone. Busy hours groups readings by each airport's local hour.

Queue length averages reported positions across open readings, including zeros. Peak is the highest single count and empty is the share of those readings with nobody waiting. Missing counts and closed queues don't contribute. The readings chart counts all saved samples, including closed queues, which poll less frequently. Lower volume alone doesn't imply a scraper failure.

Orange shows provider estimates. Blue divides each lounge's queue length by its rate of visible decreases over the preceding 30 minutes. For example, 8 waiting after 10 positions cleared in 30 minutes gives 24 minutes. An empty open queue counts as zero. Otherwise the estimate requires at least 3 positions of decreases and 28 minutes of continuous open readings with no gap over 2 minutes. Arrivals can mask departures, and cancellations look like admissions. Neither line measures individual waits. Each averages its available open readings independently, so coverage can differ. Hover to compare sample counts.

Scraper errors and cooldowns reflect the current process. The dashboard marks readings stale after 3 minutes (17 for closed queues) and hides stale waits. The last reading and history survive restarts.

### Optional HTTP proxies

The recorder reads `proxies.txt` at startup, one HTTP URL per line. It ignores blank lines and lines starting with `#`. The Docker image bundles this file, so rebuild after edits or mount a replacement at `/app/proxies.txt`. With no entries, Bun uses its normal network settings.

Keep credentials out of this public file. Set `SCRAPER_PROXIES` to a JSON array to replace the file's list. For `docker run`, also pass `-e SCRAPER_PROXIES` before the image name. Use Bun 1.4.4 as in the Docker image so a proxy refusing a CONNECT tunnel is distinguishable from a provider rejecting a read.

To screen candidates, put one proxy URL per line in a file and run `bun scripts/check-proxies.ts candidates.txt`. It tests each one through a real HTTPS tunnel to both providers and prints the working ones fastest first; add `--append` to copy them into `proxies.txt`, skipping duplicates.

```bash
export SCRAPER_PROXIES='["http://user:password@proxy-a.example:8080","http://proxy-b.example:8080"]'
docker compose up -d
```

Use distinct HTTP URLs, percent-encode credentials, and supply at least two endpoints for failover. Each provider sticks to a working proxy. A network failure allows one retry on a different endpoint within the minute. If none is available, the recorder keeps earlier samples and skips the rest of that provider's round. A configured pool never falls back to a direct connection, even for `NO_PROXY` hosts.

Connection refusal or proxy DNS failure takes an endpoint out of service for all providers. Two consecutive ambiguous failures (such as timeouts) isolate it only for that provider. After 5 minutes, a normal read tests recovery. Failed probes double the delay up to 60 minutes. The pool resets on restart. Logs number proxies from 1 in configuration order. Provider 403 and 429 responses still pause that provider and honor `Retry-After`.

## Analyze

Open the database with the [DuckDB CLI](https://duckdb.org/docs/installation/):

```bash
duckdb -readonly lounges.duckdb
```

```sql
-- Average queue by local hour of day, per lounge
SELECT name, local_hour, avg(waiting) AS avg_waiting, avg(wait_minutes) AS avg_wait_min
FROM readings_local WHERE open GROUP BY ALL ORDER BY name, local_hour;
```

When running without Docker, you can query the live file: the service only opens it for a moment each minute. Close your session when done, though; while it is open, the service's writes fail and those minutes are skipped.

### Tables

- `readings`: one row per lounge per minute, keyed by `site_id`. Times are stored as UTC instants: `round_at` is shared by every lounge in a round (use it to compare lounges at the same moment), `taken_at` is when that lounge was actually read. `seconds_per_position` is WaitWell's estimate of how long each person ahead of you adds. `message` is only set on readings before Dec 2026.
- `lounges`: name, airport, time zone, provider and external ID. Existing WaitWell site IDs stay unchanged. SFO uses local `site_id` -1.
- `lounge_state_changes`: one row when the reported queue status, hours, maximum size or online entry types change. New state JSON uses those shared fields. Older WaitWell snapshots retain the full config. The first reading after upgrade starts a new baseline.
- `readings_local` (view): `readings` joined with `lounges`, plus `local_time`, `local_hour`, and `local_dow` (1 = Monday) in each lounge's own time zone, and the `queue_closed` and `online_join_types` in effect at that reading.

### Comparing providers

Use `wait_seconds` for precise estimates and `wait_minutes` for rounded estimates including historical data. Optional fields are SQL `NULL` when unavailable. `waiting` retains the reported count, which is parties at SFO. Use `waiting_parties` and `waiting_guests` when the unit matters. Serving counts do not establish lounge occupancy. `queue_full` is separate from `open`.

```sql
SELECT local_time, waiting_parties, waiting_guests, serving_parties, serving_guests,
       wait_lower_seconds, wait_seconds, wait_upper_seconds,
       waiting_parties_by_size[2] AS pairs_waiting, wait_seconds_by_party_size[2] AS pair_wait
FROM readings_local WHERE airport = 'SFO' ORDER BY taken_at DESC LIMIT 10;
```

## Code

- `index.ts`: register each site with a configured `Scraper` from `lib/scraper.ts`. Each adapter performs one read, converts durations to seconds, and omits unsupported fields.
- `lib/recorder.ts`: runs providers in parallel and sites within a provider sequentially. Retries transient reads once. A 403 or 429 pauses only that provider, respecting `Retry-After` or backing off from 5 to 60 minutes.
- `lib/database.ts`: upgrades existing databases at startup and writes shared readings and state changes.
- `lib/waitwhile.ts`: read-only Waitwhile location adapter. The endpoint is undocumented and can change.
- `lib/moviik.ts`: read-only adapter for Delta's Moviik virtual-ticket dispensers (TPA). It logs in with the club's QR-code key and never takes a ticket.
- `lib/lounges.ts`: the lounges to track, with their WaitWell site and queue IDs.
- `lib/waitwell.ts`: unofficial WaitWell SDK: queue status and config for any lounge; join, leave, and ticket status for OAK only. See `LEARNINGS.md` for how the API works.
