import { database } from "./lib/database";
import { LOUNGES, MOVIIK_LOUNGES, WAITWHILE_LOUNGES } from "./lib/lounges";
import { moviik } from "./lib/moviik";
import { proxyUrls } from "./lib/proxies";
import { recorder } from "./lib/recorder";
import type { Site } from "./lib/scraper";
import { waitwell } from "./lib/waitwell";
import { waitwhile } from "./lib/waitwhile";
import { serve } from "./server";

const sites: Site[] = [
  ...LOUNGES.map(lounge => ({ ...lounge, scraper: waitwell(lounge) })),
  ...WAITWHILE_LOUNGES.map(({ slug, ...lounge }) => ({ ...lounge, scraper: waitwhile(slug) })),
  ...MOVIIK_LOUNGES.map(({ connectionKey, ...lounge }) => ({ ...lounge, scraper: moviik(connectionKey) })),
];

const path = process.env.DB_PATH ?? "lounges.duckdb";
const proxies = proxyUrls(process.env.SCRAPER_PROXIES, await Bun.file(`${import.meta.dir}/proxies.txt`).text());
const takeReadings = recorder(sites, await database(path, sites), proxies);
// Bun.cron exits the process on an unhandled rejection.
const safeReadings = () => takeReadings().catch(err => console.error(new Date().toISOString(), "readings failed:", err));

// As a container's PID 1, Bun ignores SIGTERM unless it has a handler.
process.on("SIGTERM", () => process.exit(0));
if (Bun.argv.includes("--dashboard")) await serve(path, takeReadings.health);
await safeReadings();
Bun.cron("* * * * *", safeReadings);
console.log(`Recording ${sites.length} lounges every minute to ${path}`);
