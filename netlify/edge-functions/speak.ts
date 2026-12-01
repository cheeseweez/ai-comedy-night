// POST /api/speak  { text: string, voiceId: string, settings?: {...}, password: string }
// Converts the delivery markup, calls ElevenLabs TTS, returns audio/mpeg.

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  let body: {
    text?: string;
    voiceId?: string;
    password?: string;
    settings?: { stability?: number; style?: number; similarity_boost?: number };
  };
  try {
    body = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const { text, voiceId, password, settings = {} } = body;
  if (password !== Deno.env.get("EVENT_PASSWORD")) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!text || !voiceId) {
    return new Response("Missing text or voiceId", { status: 400 });
  }

  const apiKey = Deno.env.get("ELEVENLABS_API_KEY");
  if (!apiKey) {
    return new Response("Server misconfigured: no ELEVENLABS_API_KEY", { status: 500 });
  }
  const model = Deno.env.get("ELEVENLABS_MODEL") ?? "eleven_multilingual_v2";

  const spoken = toSpeakable(text);

  const upstream = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "content-type": "application/json",
        accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: spoken,
        model_id: model,
        voice_settings: {
          stability: settings.stability ?? 0.5,
          similarity_boost: settings.similarity_boost ?? 0.75,
          style: settings.style ?? 0.0,
          use_speaker_boost: true,
        },
      }),
    },
  );

  if (!upstream.ok || !upstream.body) {
    const err = await upstream.text();
    return new Response(`TTS error (${upstream.status}): ${err}`, { status: 502 });
  }

  return new Response(upstream.body, {
    headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
  });
}

// Convert the Writers' Room delivery markup into something the voice model reads well.
// Clean the script for the turbo model, which reads any markup literally.
// [pause .8s] -> <break time="0.8s"/> ; every other [tag] removed ; *word* -> word ; {pace:...} removed.
// (Eleven v3 would apply [dry]/[sarcastic] as tone, but turbo just speaks them, so we strip them.)
function toSpeakable(text: string): string {
  // parseFloat normalizes ".3" to "0.3": a bare leading dot may not survive the SSML parser,
  // which would silently drop every sub-second beat and flatten the delivery.
  let t = text.replace(
    /\[pause\s+([0-9.]+)\s*s\]/gi,
    (_m, n) => {
      const secs = parseFloat(n);
      return Number.isFinite(secs) ? `<break time="${secs}s"/>` : "";
    },
  );
  // Drop all remaining delivery tags: [dry], [sarcastic], [flat], [sighs], etc.
  t = t.replace(/\[[^\]]*\]/g, "");
  // Emphasis: turbo has no emphasis markup, so keep the word and drop the asterisks.
  t = t.replace(/\*+([^*]+)\*+/g, "$1");
  t = t.replace(/\*/g, "");
  // ALL-CAPS words (4+ letters) are spelled out letter by letter by the voice model
  // (EGGS -> "E G G S"). Down-case them so they read as words. Short acronyms like
  // AI, TV, FBI, CEO stay as-is, which is how they should be read.
  t = t.replace(/\b[A-Z]{4,}\b/g, (m) => m.toLowerCase());
  // Stage/pace directions in braces.
  t = t.replace(/\{[^}]*\}/g, "");
  // Tidy the whitespace the removals leave behind.
  t = t.replace(/[ \t]{2,}/g, " ").replace(/ +([,.!?])/g, "$1");
  return t.trim();
}

export const config = { path: "/api/speak" };
