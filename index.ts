import { database } from "./lib/database";
import { LOUNGES } from "./lib/lounges";
import { recorder } from "./lib/recorder";
import type { Site } from "./lib/scraper";
import { waitwell } from "./lib/waitwell";
import { waitwhile } from "./lib/waitwhile";

const sites: Site[] = [
  ...LOUNGES.map(lounge => ({ ...lounge, scraper: waitwell(lounge) })),
  {
    siteId: -1, airport: "SFO", name: "The Club SFO", timeZone: "America/Los_Angeles",
    scraper: waitwhile("the-club-sfo"),
  },
];

const path = process.env.DB_PATH ?? "lounges.duckdb";
const takeReadings = recorder(sites, await database(path, sites));
// Bun.cron exits the process on an unhandled rejection.
const safeReadings = () => takeReadings().catch(err => console.error(new Date().toISOString(), "readings failed:", err));

// As a container's PID 1, Bun ignores SIGTERM unless it has a handler.
process.on("SIGTERM", () => process.exit(0));
await safeReadings();
Bun.cron("* * * * *", safeReadings);
console.log(`Recording ${sites.length} lounges every minute to ${path}`);
