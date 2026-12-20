import type { Scraper } from "./scraper";

// Delta's Moviik virtual-ticket dispenser for one club (see LEARNINGS.md). Logs in as the
// dispenser and reads its lines; it never takes a ticket.
export function moviik(connectionKey: string): Scraper {
  const base = "https://delta.us.moviik.com/api";
  return {
    provider: "moviik",
    externalId: connectionKey,
    async read(request) {
      const login = await request(`${base}/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ connection_key: connectionKey }),
      });
      const { jwt_token }: any = await login.json();
      const response = await request(`${base}/vdispenser/services`, { headers: { authorization: `Bearer ${jwt_token}` } });
      const services: any[] = await response.json();
      // waiting_count is omitted when a line is empty; waiting_time_average is in seconds.
      // There's no open flag; the dispenser hands out tickets while a line's service is active.
      return {
        reading: {
          open: services.some(s => s.service?.status === "active"),
          waiting: services.reduce((n, s) => n + (s.waiting_count ?? 0) + (s.priority_waiting_count ?? 0), 0),
          waitSeconds: Math.round(Math.max(0, ...services.map(s => s.stats?.waiting_time_average ?? 0))),
        },
      };
    },
  };
}
