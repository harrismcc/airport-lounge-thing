import { dashboard } from "./lib/dashboard";
import type { Health } from "./lib/recorder";

export async function serve(path: string, health: Record<string, Health>) {
  const entry = `${import.meta.dir}/dist/server/server.js`;
  const app = (await import(entry)).default;
  const client = `${import.meta.dir}/dist/client`;
  const assets = new Set(Array.from(new Bun.Glob("assets/**").scanSync(client)));
  const server = Bun.serve({
    port: process.env.PORT ?? 3000,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/api/dashboard") return dashboard(path, health, url.searchParams);
      const file = url.pathname.slice(1);
      if (assets.has(file)) return new Response(Bun.file(`${client}/${file}`));
      return app.fetch(req);
    },
    error(error) {
      console.error(error);
      return new Response("Dashboard unavailable", { status: 500 });
    },
  });
  console.log(`Dashboard listening on port ${server.port}`);
}
