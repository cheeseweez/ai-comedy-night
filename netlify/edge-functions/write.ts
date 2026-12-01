// POST /api/write
//   First draft:  { brief, password }
//   Revision:     { brief, password, revision: { previousDraft, weakestLine, fixDirective, weakPunchlines } }
// Non-streaming: a 30-second set is short, so it returns well within the edge time limit.
// Returns { script, meta } JSON: script for TTS/display, meta as the critic's structure ground truth.

import { WRITERS_ROOM, parseWritersRoomOutput } from "../../lib/writers-room.ts";
import { fetchWithRetry } from "../../lib/retry.ts";

interface Revision {
  previousDraft?: string;
  weakestLine?: string;
  fixDirective?: string;
  weakPunchlines?: Array<{ line: string; grade: string; why?: string }>;
  keepLines?: string[];
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let body: { brief?: string; password?: string; revision?: Revision };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const { brief, password, revision } = body;
  if (password !== Deno.env.get("EVENT_PASSWORD")) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!brief || typeof brief !== "string") {
    return new Response("Missing brief", { status: 400 });
  }

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) {
    return new Response("Server misconfigured: no ANTHROPIC_API_KEY", { status: 500 });
  }

  const userContent = buildUserContent(brief, revision);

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
      max_tokens: 3000,
      system: [
        { type: "text", text: WRITERS_ROOM, cache_control: { type: "ephemeral" } },
      ],
      messages: [{ role: "user", content: userContent }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    return new Response(`Upstream error (${res.status}): ${err}`, { status: 502 });
  }

  const data = await res.json();
  const text = Array.isArray(data.content)
    ? data.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("")
    : "";

  // Split the two-block output into a clean script (for TTS/display) and the
  // structure metadata sidecar (ground truth for the critic).
  const out = parseWritersRoomOutput(text);
  return new Response(JSON.stringify(out), {
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function buildUserContent(brief: string, revision?: Revision): string {
  if (!revision || !revision.previousDraft) return brief;
  const weak = (revision.weakPunchlines ?? [])
    .map((p) => `- "${p.line}" (${p.grade}: ${p.why ?? "not a real laugh"})`)
    .join("\n");
  const keep = (revision.keepLines ?? [])
    .map((l) => `- "${l}"`)
    .join("\n");
  return [
    brief,
    "",
    "PREVIOUS DRAFT (your best so far, edit it surgically):",
    revision.previousDraft,
    "",
    keep
      ? "LINES THAT ALREADY LAND. Keep these EXACTLY, word for word. Do not rewrite, reorder, or cut them:\n" + keep
      : "",
    "",
    "THE CRITIC (fix ONLY these, leave everything else alone):",
    revision.weakestLine ? `- Weakest line: ${revision.weakestLine}` : "",
    revision.fixDirective ? `- Fix: ${revision.fixDirective}` : "",
    weak ? "- Punches that are not real laughs. Replace each with a concrete, literal, broken-assumption punch:\n" + weak : "",
    "",
    "Edit surgically. Keep every line marked as already landing, word for word, and keep the structure. Replace only the weak punches. Never trade a working line for a clever one. The closer must be a real LAUGH: a broken assumption on a concrete image, never a merely admired comparison and never a restatement. Output the two blocks (script then meta) exactly as specified in OUTPUT FORMAT, and nothing else.",
  ]
    .filter(Boolean)
    .join("\n");
}

export const config = { path: "/api/write" };
