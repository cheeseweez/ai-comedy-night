// POST /api/critique  { script: string, meta?: object, brief: string, password: string }
// Runs the harsh critic (Opus 4.8, JSON output), returns the scored scorecard.
// meta is the writer's structure sidecar, used as ground truth for structure.

import { CRITIC_SYSTEM, CRITIC_SCHEMA, scoreCard, buildCriticInput } from "../../lib/critic.ts";
import { fetchWithRetry } from "../../lib/retry.ts";

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let body: { script?: string; meta?: unknown; brief?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const { script, meta, brief, password } = body;
  if (password !== Deno.env.get("EVENT_PASSWORD")) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!script) {
    return new Response("Missing script", { status: 400 });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return new Response("Server misconfigured: no ANTHROPIC_API_KEY", { status: 500 });
  }

  const userContent =
    `BRIEF (the comedian, register, edge, off-limits):\n${brief ?? "(none provided)"}\n\n` +
    buildCriticInput({ script, meta: meta ?? null });

  const res = await fetchWithRetry("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-opus-4-8",
      thinking: { type: "disabled" },
      max_tokens: 4000,
      system: [
        { type: "text", text: CRITIC_SYSTEM, cache_control: { type: "ephemeral" } },
      ],
      output_config: { format: { type: "json_schema", schema: CRITIC_SCHEMA } },
      messages: [{ role: "user", content: userContent }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    return new Response(`Critic error (${res.status}): ${err}`, { status: 502 });
  }

  const data = await res.json();
  const texts = Array.isArray(data.content)
    ? data.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("")
    : "";
  if (!texts.trim()) {
    return new Response(`Critic returned no text (stop_reason: ${data.stop_reason ?? "unknown"})`, { status: 502 });
  }

  let raw = texts.replace(/```json/gi, "").replace(/```/g, "").trim();
  const s = raw.indexOf("{");
  const e = raw.lastIndexOf("}");
  if (s >= 0 && e > s) raw = raw.slice(s, e + 1);

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return new Response(`Critic returned invalid JSON: ${raw.slice(0, 200)}`, { status: 502 });
  }

  const card = scoreCard(parsed);
  return new Response(JSON.stringify(card), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export const config = { path: "/api/critique" };
