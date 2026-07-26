// Route handler. Reachable by convention, imports nothing first-party.
export async function GET() {
  return Response.json({ ok: true, at: new Date().toISOString() });
}
