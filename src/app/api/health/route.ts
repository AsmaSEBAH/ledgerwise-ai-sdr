// Public (see src/proxy.ts) and never touches the database, so uptime checks stay cheap
// and keep working even if the database is down.
export function GET() {
  return Response.json({ ok: true });
}
