// POST /api/auth  { password }
// Validates the event password once, at the entry gate, so write/play never re-prompt.
// Returns 200 if it matches EVENT_PASSWORD, 401 otherwise.

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }
  let body: { password?: string };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const ok = body.password === Deno.env.get("EVENT_PASSWORD");
  return new Response(ok ? "ok" : "no", {
    status: ok ? 200 : 401,
    headers: { "cache-control": "no-store" },
  });
}

export const config = { path: "/api/auth" };
