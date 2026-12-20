import { database } from "./lib/database";
import { LOUNGES } from "./lib/lounges";
import { proxyUrls } from "./lib/proxies";
import { recorder } from "./lib/recorder";
import type { Site } from "./lib/scraper";
import { waitwell } from "./lib/waitwell";
import { waitwhile } from "./lib/waitwhile";
import { serve } from "./server";

const sites: Site[] = [
  ...LOUNGES.map(lounge => ({ ...lounge, scraper: waitwell(lounge) })),
  {
    siteId: -1, airport: "SFO", name: "The Club SFO", timeZone: "America/Los_Angeles",
    scraper: waitwhile("the-club-sfo"),
  },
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
