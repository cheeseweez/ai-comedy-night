"use strict";

const CFG = window.OPEN_MIC_CONFIG;
const VOICES = CFG.voices;
const MAX_PASSES = CFG.loop.maxPasses;
// The critic scorecard (scores + punch-by-punch analysis) shows by default so participants
// see how their set was judged. Add ?test=0 to hide it for a clean audience-facing view.
const TEST = new URLSearchParams(location.search).get("test") !== "0";

let selectedKey = VOICES[0].key;
let lastBrief = null;
let lastAudioUrl = null;
let lastLaughLines = null; // exact lines the critic graded a real LAUGH, for the crowd-laugh track
let renderCache = { key: null, url: null, blob: null, ext: null }; // reuse audio until the script/voice changes

// ---------- Password gate ----------
const gate = document.getElementById("gate");
function getPassword() { return sessionStorage.getItem("openmic_pw") || ""; }
function openGate() { gate.classList.remove("hidden"); }
function closeGate() { gate.classList.add("hidden"); }
const gateErr = document.getElementById("gate-err");
function showGateError(msg) { gateErr.textContent = msg; gateErr.hidden = false; }
function clearGateError() { gateErr.textContent = ""; gateErr.hidden = true; }

const gateGo = document.getElementById("gate-go");
gateGo.addEventListener("click", async () => {
  const v = document.getElementById("gate-input").value.trim();
  if (!v) return;
  const label = gateGo.textContent;
  gateGo.disabled = true;
  gateGo.textContent = "Checking…";
  clearGateError();
  try {
    // Validate ONCE here so write and play never ask again.
    const res = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: v }),
    });
    if (res.ok) {
      sessionStorage.setItem("openmic_pw", v);
      closeGate();
    } else {
      showGateError("That password is not right. Try again.");
    }
  } catch (e) {
    showGateError("Network error. Try again.");
  } finally {
    gateGo.disabled = false;
    gateGo.textContent = label;
  }
});
document.getElementById("gate-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") gateGo.click();
});
if (getPassword()) closeGate(); else openGate();

// ---------- Step navigation ----------
function goto(step) {
  document.querySelectorAll(".step").forEach((s) => s.classList.remove("active"));
  document.getElementById("step-" + step).classList.add("active");
  document.querySelectorAll("nav.steps button").forEach((b) =>
    b.setAttribute("aria-current", b.dataset.step === step ? "true" : "false"));
  window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll("nav.steps button").forEach((b) =>
  b.addEventListener("click", () => goto(b.dataset.step)));

// ---------- Voice picker ----------
const voiceSelect = document.getElementById("voice-select");
VOICES.forEach((v) => {
  const opt = document.createElement("option");
  opt.value = v.key;
  opt.textContent = `${v.name} (${v.label})`;
  voiceSelect.appendChild(opt);
});
voiceSelect.value = selectedKey;
voiceSelect.addEventListener("change", () => { selectedKey = voiceSelect.value; });
function personaByKey(k) { return VOICES.find((v) => v.key === k); }

// ---------- Voice preview (hear a sample before choosing) ----------
const PREVIEW_LINE = "Testing, testing. Please, no heckling the writer. Only the robot.";
let previewAudio = null;
function stopPreview() { if (previewAudio) { previewAudio.pause(); previewAudio = null; } }
const previewBtn = document.getElementById("voice-preview");
const previewMsg = document.getElementById("preview-msg");
if (previewBtn) {
  previewBtn.addEventListener("click", async () => {
    const p = personaByKey(selectedKey);
    if (!p) return;
    stopPreview();
    const label = previewBtn.textContent;
    previewBtn.disabled = true;
    previewBtn.textContent = "Loading…";
    if (previewMsg) previewMsg.hidden = true;
    try {
      const blob = await speak(PREVIEW_LINE, p.voiceId, p.settings);
      const url = URL.createObjectURL(blob);
      previewAudio = new Audio(url); // isolated from the stage #player and the visualizer
      previewAudio.addEventListener("ended", () => URL.revokeObjectURL(url));
      await previewAudio.play();
    } catch (err) {
      if (previewMsg) showMsg(previewMsg, "Preview failed: " + err.message, "err");
    } finally {
      previewBtn.disabled = false;
      previewBtn.textContent = label;
    }
  });
  // Switching the voice stops any sample that's playing.
  voiceSelect.addEventListener("change", stopPreview);
}

// ---------- Build the brief ----------
function compileBrief() {
  const val = (id) => (document.getElementById(id).value || "").trim();
  const radio = (n) => { const el = document.querySelector(`input[name="${n}"]:checked`); return el ? el.value : ""; };
  const p = personaByKey(selectedKey);
  const targets = Array.from(document.querySelectorAll("#targets input:checked")).map((c) => c.value);
  const specs = [val("spec1"), val("spec2"), val("spec3")].filter(Boolean);
  const dash = "—";
  return [
    "COMEDIAN: " + (val("name") || dash) + " — " + (val("deal") || dash),
    "VOICE AND REGISTER: " + p.register + " (" + p.name + ")",
    "",
    "TOPIC: " + (val("topic") || dash),
    "THE TAKE: the funny thing about it is " + (val("take") || dash),
    "MAKING FUN OF: " + (targets.length ? targets.join(", ") : dash) + " (never the audience)",
    "SPECIFICS: " + (specs.length ? specs.join(" · ") : dash),
    "",
    "LEAN INTO BEING AN AI: " + (radio("ai") || "no"),
    "TRUE DETAIL: " + (val("detail") || dash),
    "EDGE: dark (morbid, taboo, bleak is fair game). OFF-LIMITS: " + (val("offlimits") || "none"),
  ].join("\n");
}

// ---------- The loop ----------
const setOutput = document.getElementById("set-output");
document.getElementById("generate").addEventListener("click", () => runLoop(compileBrief()));
document.getElementById("startover").addEventListener("click", () => { goto("intake"); });

// Play stays hidden until a draft is final. Pressing it mid-loop fires speak.ts
// alongside the running write/critique calls and times the edge function out.
function setPerformReady(ready) {
  const btn = document.getElementById("perform");
  if (btn) btn.hidden = !ready;
  const script = document.getElementById("download-script");
  if (script) script.hidden = !ready;
  const stage = document.getElementById("stage-card");
  if (stage) stage.hidden = !ready;
}

async function runLoop(brief) {
  lastBrief = brief;
  goto("result");
  clearScorecard();
  setPerformReady(false);
  setOutput.value = "";
  progress("Writing the set…");
  try {
    let current = await callWrite(brief); // { script, meta }
    let best = null; // { draft, card } — the highest-scoring pass so far
    let pass = 1;
    while (true) {
      progress(`Reading the room… (pass ${pass})`);
      const card = await callCritique(current, brief);
      if (TEST) appendScorecard(card, pass, current.script);
      if (!best || card.overall > best.card.overall) best = { draft: current, card };
      // Stop only when the critic passes it (6+, see lib/critic.ts) or the cap is hit.
      if (card.pass || pass >= MAX_PASSES) break;
      pass += 1;
      progress(`Punching it up… (pass ${pass})`);
      // Revise from the BEST draft so far, so a regressed pass never drags the next down.
      current = await callWrite(brief, {
        previousDraft: best.draft.script,
        weakestLine: best.card.weakest_line,
        fixDirective: best.card.fix_directive,
        weakPunchlines: best.card.weakPunchlines,
        keepLines: strongLines(best.card),
      });
    }
    finalize(best.draft.script, best.card); // always ship the best pass, never a regressed one
  } catch (err) {
    progress("Something went wrong: " + err.message, true);
  }
}

// The lines the critic graded a real LAUGH: protected on the next rewrite.
function strongLines(card) {
  return (card.punchlines || [])
    .filter((p) => (p.eff || p.grade) === "LAUGH")
    .map((p) => p.line)
    .filter(Boolean);
}

function finalize(draft, card) {
  setOutput.value = draft;
  lastLaughLines = strongLines(card); // funny lines get a crowd laugh spliced in on Play
  setPerformReady(true);
  if (TEST) {
    progress(card.pass ? `Done. Passed at ${card.overall}/10.` : `Done. Best pass ${card.overall}/10 (cap reached).`, false, true);
  } else {
    progress("Your set is ready. Press Play.", false, true);
  }
  const entry = {
    id: Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    ts: Date.now(),
    name: (document.getElementById("name").value || "Untitled").trim(),
    voiceKey: selectedKey,
    voiceLabel: (personaByKey(selectedKey) || {}).name || "",
    script: draft,
    overall: card.overall,
    pass: card.pass,
    card: card,          // full scorecard, kept for the feedback corpus
    brief: lastBrief,    // the intake this set was written from
  };
  addToHistory(entry);
  Stage.load(entry); // arm the host controls with this set
}

async function callWrite(brief, revision) {
  const res = await fetch("/api/write", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ brief, revision, password: getPassword() }),
  });
  if (!res.ok) throw new Error((await res.text()) || ("HTTP " + res.status));
  const out = await res.json(); // { script, meta }
  out.script = (out.script || "").trim();
  if (TEST) { setOutput.value = out.script; }
  return out;
}

async function callCritique(draft, brief) {
  const res = await fetch("/api/critique", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ script: draft.script, meta: draft.meta, brief, password: getPassword() }),
  });
  if (!res.ok) throw new Error((await res.text()) || ("HTTP " + res.status));
  return await res.json();
}

// ---------- Perform (TTS) ----------
document.getElementById("perform").addEventListener("click", async () => {
  const p = personaByKey(selectedKey);
  const text = setOutput.value.trim();
  const msg = document.getElementById("perform-msg");
  const btn = document.getElementById("perform");
  if (!text) { showMsg(msg, "Nothing to perform yet.", "err"); return; }
  showMsg(msg, "Rendering audio…", "");
  btn.disabled = true;
  try {
    const { ext, url, cached } = await getRenderedAudio(text, p);
    lastAudioUrl = url;
    const player = document.getElementById("player");
    player.src = url;
    player.hidden = false;
    await player.play();
    const dl = document.getElementById("download-audio");
    dl.disabled = false;
    dl.onclick = () => triggerDownload(lastAudioUrl, filename(ext));
    showMsg(msg, cached ? "Playing (cached, no new ElevenLabs render)." : "Playing. Download the audio for the show.", "ok");
  } catch (err) {
    showMsg(msg, "Error: " + err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("download-script").addEventListener("click", () => {
  const blob = new Blob([setOutput.value], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename(".txt"));
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});

// ---------- Local history (this browser) ----------
const HISTORY_KEY = "openmic_history";
const HISTORY_MAX = 50;
function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; } catch { return []; }
}
function saveHistoryList(arr) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(0, HISTORY_MAX))); } catch (e) {}
}
function addToHistory(entry) {
  const arr = loadHistory();
  arr.unshift(entry);
  saveHistoryList(arr);
}
function deleteHistoryEntry(id) {
  saveHistoryList(loadHistory().filter((e) => e.id !== id));
  renderHistory();
}
function openHistoryEntry(id) {
  const entry = loadHistory().find((e) => e.id === id);
  if (!entry) return;
  setOutput.value = entry.script || "";
  lastLaughLines = null; // history entries carry no critic card, so no laugh track
  if (entry.voiceKey) {
    selectedKey = entry.voiceKey;
    if (voiceSelect) voiceSelect.value = entry.voiceKey;
  }
  closeHistory();
  goto("result");
  setPerformReady(true); // a saved set is already final
  Stage.load(entry);     // a re-run set can go to the board too
  progress("Loaded from history. Press Play.", false, true);
}
function renderHistory() {
  const list = document.getElementById("history-list");
  const items = loadHistory();
  list.innerHTML = "";
  if (!items.length) {
    const p = document.createElement("p");
    p.className = "hist-empty";
    p.textContent = "No saved sets yet. Generate one and it shows up here.";
    list.appendChild(p);
    return;
  }
  for (const e of items) {
    const row = document.createElement("div");
    row.className = "hist-row";

    const meta = document.createElement("div");
    meta.className = "hist-meta";
    const title = document.createElement("div");
    title.className = "hist-title";
    title.textContent = e.name || "Untitled";
    const sub = document.createElement("div");
    sub.className = "hist-sub";
    const date = new Date(e.ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    sub.textContent = `${date} · ${e.voiceLabel || "?"} · ${e.overall ?? "?"}/10${e.pass ? " · PASS" : ""}`;
    meta.appendChild(title);
    meta.appendChild(sub);

    const actions = document.createElement("div");
    actions.className = "hist-actions";
    const openB = document.createElement("button");
    openB.className = "ghost"; openB.textContent = "Open";
    openB.addEventListener("click", () => openHistoryEntry(e.id));
    const dlB = document.createElement("button");
    dlB.className = "ghost"; dlB.textContent = "Download";
    dlB.addEventListener("click", () => {
      const blob = new Blob([e.script || ""], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      triggerDownload(url, (e.name || "open-mic").replace(/[^a-z0-9]+/gi, "-").toLowerCase() + ".txt");
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    });
    const delB = document.createElement("button");
    delB.className = "ghost"; delB.textContent = "Delete";
    delB.addEventListener("click", () => deleteHistoryEntry(e.id));
    actions.appendChild(openB);
    actions.appendChild(dlB);
    actions.appendChild(delB);

    row.appendChild(meta);
    row.appendChild(actions);
    list.appendChild(row);
  }
}
const historyModal = document.getElementById("history");
function openHistory() { renderHistory(); historyModal.hidden = false; }
function closeHistory() { historyModal.hidden = true; }
document.getElementById("history-open").addEventListener("click", openHistory);
document.getElementById("history-close").addEventListener("click", closeHistory);
historyModal.addEventListener("click", (e) => { if (e.target === historyModal) closeHistory(); });

async function speak(text, voiceId, settings) {
  const res = await fetch("/api/speak", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, voiceId, settings, password: getPassword() }),
  });
  if (!res.ok) throw new Error((await res.text()) || ("HTTP " + res.status));
  return await res.blob();
}

// ---------- Crowd-laugh track ----------
// After each line the critic graded a real LAUGH, splice a ~2s crowd laugh into
// the audio. We segment the script at those lines, TTS each segment, and stitch
// the pieces plus the laugh clip into one blob so the player, downloads, and
// visualizer all keep working. The laugh is a static clip (laugh.mp3, generated
// once with ElevenLabs sound effects); if it doesn't load we render clean with no laughs.
let buildCtx = null;
function getBuildCtx() {
  if (!buildCtx) buildCtx = new (window.AudioContext || window.webkitAudioContext)();
  return buildCtx;
}
let laughBufferPromise = null;
function getLaughBuffer() {
  if (!laughBufferPromise) {
    laughBufferPromise = fetchLaughArrayBuffer()
      .then((buf) => getBuildCtx().decodeAudioData(buf))
      .catch(() => null); // unavailable or undecodable: no laughs
  }
  return laughBufferPromise;
}
// Static crowd-laugh clip only. (There used to be an ungated /api/laugh endpoint
// that called ElevenLabs on every request; it was removed so it can't burn credits.)
async function fetchLaughArrayBuffer() {
  for (const url of ["laugh.mp3"]) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.arrayBuffer();
    } catch (e) { /* try the next source */ }
  }
  throw new Error("no laugh clip");
}

// Strip [pause] markup, emphasis, and punctuation so a critic quote can be matched
// against the script even when the two differ by markup or trailing punctuation.
function normalizeForMatch(s) {
  return (s || "")
    .replace(/\[[^\]]*\]/g, " ")          // [pause .3s], [dry], etc.
    .replace(/[*_`~"'".,!?;:()\-]/g, " ") // emphasis marks + punctuation
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Split the script into sentences, keeping the original text (and [pause] markup)
// so each piece still reads correctly through TTS.
function splitIntoSentences(script) {
  return script
    .split(/(?<=[.!?]["')\]]?)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// Group the script into segments, marking a laugh after every sentence that
// contains a line the critic graded a real LAUGH. The laugh lands at the
// sentence boundary, never mid-sentence.
function splitScriptByLaughs(script, laughLines) {
  const keys = (laughLines || [])
    .map(normalizeForMatch)
    .filter((k) => k.length >= 4);
  if (!keys.length) return [{ text: script, laughAfter: false }];

  const sentences = splitIntoSentences(script);
  const segs = [];
  let buf = [];
  for (const sentence of sentences) {
    buf.push(sentence);
    const norm = normalizeForMatch(sentence);
    // The sentence is laughable if it contains one of the critic's LAUGH phrases.
    if (keys.some((k) => norm.includes(k))) {
      segs.push({ text: buf.join(" ").trim(), laughAfter: true });
      buf = [];
    }
  }
  if (buf.length) segs.push({ text: buf.join(" ").trim(), laughAfter: false });
  return segs.filter((s) => s.text);
}

// Manual placement: split the script on the inline [laugh] command so a 2-second
// laugh plays exactly where the writer typed it. Returns null if there are none.
function splitScriptByLaughTokens(script) {
  if (!/\[laugh\]/i.test(script)) return null;
  const parts = script.split(/\[laugh\]/gi);
  const segs = [];
  for (let i = 0; i < parts.length; i++) {
    const text = (parts[i] || "").trim();
    const laughAfter = i < parts.length - 1; // a [laugh] followed this chunk
    if (text) {
      segs.push({ text, laughAfter });
    } else if (laughAfter) {
      // Empty chunk before a [laugh] (leading or back-to-back markers).
      if (segs.length) segs[segs.length - 1].laughAfter = true;
      else segs.push({ text: "", laughAfter: true });
    }
  }
  return segs.filter((s) => s.text || s.laughAfter);
}

// First N seconds of a buffer (defaults to 2), so the laugh is always ~2s.
function clip2s(ctx, buf, seconds = 2) {
  const maxLen = Math.min(buf.length, Math.floor(ctx.sampleRate * seconds));
  if (maxLen >= buf.length) return buf;
  const out = ctx.createBuffer(buf.numberOfChannels, maxLen, ctx.sampleRate);
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    out.getChannelData(ch).set(buf.getChannelData(ch).subarray(0, maxLen));
  }
  return out;
}

function concatBuffers(ctx, buffers) {
  let channels = 1, length = 0;
  for (const b of buffers) { channels = Math.max(channels, b.numberOfChannels); length += b.length; }
  const out = ctx.createBuffer(channels, length, ctx.sampleRate);
  for (let ch = 0; ch < channels; ch++) {
    const dst = out.getChannelData(ch);
    let offset = 0;
    for (const b of buffers) {
      const src = b.getChannelData(Math.min(ch, b.numberOfChannels - 1));
      dst.set(src, offset);
      offset += b.length;
    }
  }
  return out;
}

// AudioBuffer -> 16-bit PCM WAV ArrayBuffer.
function encodeWav(buffer) {
  const numCh = buffer.numberOfChannels;
  const len = buffer.length;
  const blockAlign = numCh * 2;
  const dataSize = len * blockAlign;
  const arr = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arr);
  let p = 0;
  const str = (s) => { for (let i = 0; i < s.length; i++) view.setUint8(p++, s.charCodeAt(i)); };
  const u32 = (v) => { view.setUint32(p, v, true); p += 4; };
  const u16 = (v) => { view.setUint16(p, v, true); p += 2; };
  str("RIFF"); u32(36 + dataSize); str("WAVE");
  str("fmt "); u32(16); u16(1); u16(numCh); u32(buffer.sampleRate); u32(buffer.sampleRate * blockAlign); u16(blockAlign); u16(16);
  str("data"); u32(dataSize);
  const chans = [];
  for (let ch = 0; ch < numCh; ch++) chans.push(buffer.getChannelData(ch));
  for (let i = 0; i < len; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const s = Math.max(-1, Math.min(1, chans[ch][i]));
      view.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true); p += 2;
    }
  }
  return arr;
}

// Returns { blob, ext }. mp3 (single call) when there are no laughs to add,
// wav (stitched) when a laugh clip gets spliced in after the funny lines.
async function buildPerformanceAudio(script, persona) {
  // Manual [laugh] markers win; if there are none, auto-place after the critic's LAUGH lines.
  let segments = splitScriptByLaughTokens(script);
  if (!segments) segments = splitScriptByLaughs(script, lastLaughLines);
  if (segments.length <= 1 || !segments.some((s) => s.laughAfter)) {
    return { blob: await speak(script, persona.voiceId, persona.settings), ext: ".mp3" };
  }
  const rawLaugh = await getLaughBuffer();
  if (!rawLaugh) {
    // No clip available: render clean (speak.ts strips [laugh] and [pause] tags anyway).
    return { blob: await speak(script, persona.voiceId, persona.settings), ext: ".mp3" };
  }
  const ctx = getBuildCtx();
  const laughBuf = clip2s(ctx, rawLaugh); // cap the laugh at 2 seconds
  const buffers = [];
  for (const seg of segments) {
    if (seg.text) {
      const blob = await speak(seg.text, persona.voiceId, persona.settings);
      buffers.push(await ctx.decodeAudioData(await blob.arrayBuffer()));
    }
    if (seg.laughAfter) buffers.push(laughBuf);
  }
  const wav = encodeWav(concatBuffers(ctx, buffers));
  return { blob: new Blob([wav], { type: "audio/wav" }), ext: ".wav" };
}

// Render-or-reuse: the same script + voice is only sent to ElevenLabs once. Replays and
// publishing reuse the cached audio. Editing the script (or switching voice) re-renders.
function renderKey(text, persona) { return (persona && persona.voiceId) + "::" + text; }
async function getRenderedAudio(text, persona) {
  const key = renderKey(text, persona);
  if (renderCache.key === key && renderCache.blob) {
    return { blob: renderCache.blob, ext: renderCache.ext, url: renderCache.url, cached: true };
  }
  const { blob, ext } = await buildPerformanceAudio(text, persona);
  if (renderCache.url) URL.revokeObjectURL(renderCache.url);
  const url = URL.createObjectURL(blob);
  renderCache = { key, url, blob, ext };
  return { blob, ext, url, cached: false };
}

// ---------- Test-mode scorecard (plain text) ----------
function clearScorecard() {
  const el = document.getElementById("scorecard");
  el.textContent = "";
  el.hidden = true;
}
function appendScorecard(card, pass, script) {
  const el = document.getElementById("scorecard");
  const cats = card.categories || {};
  const order = ["punchline", "premise", "laugh_density", "structure", "voice", "safety"];
  const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
  let t = `PASS ${pass}  —  overall ${card.overall}/10  —  ${card.pass ? "PASS" : "FAIL"}\n`;
  for (const k of order) {
    const c = cats[k] || {};
    t += `  ${pad(k, 14)} ${c.score}/10   ${c.line || ""}\n`;
  }
  t += `  laughs ${card.laughCount ?? 0} · smirks ${card.smirkCount ?? 0}\n`;
  const chars = billableChars(script);
  t += `  elevenlabs ≈ ${chars} chars → ~${Math.round(chars * 0.5)} credits/render (turbo, 0.5/char)\n`;
  t += `  gate: punchline ${card.punchlineGatePass ? "pass" : "FAIL"} · safety ${card.safetyGatePass ? "pass" : "FAIL"}\n`;
  if (!card.pass && card.fix_directive) t += `  fix: ${card.fix_directive}\n`;

  // Punch-by-punch: every line with its effective grade and why it is not a laugh.
  const punches = card.punchlines || [];
  if (punches.length) {
    t += "  punch-by-punch (fix the SMIRKs and NODs to push higher):\n";
    for (const p of punches) {
      const grade = p.eff || p.grade || "?";
      const role = p.is_closer ? "closer" : p.is_main_punch ? "main" : "tag";
      const why = punchWhy(p, grade);
      const line = (p.line || "").replace(/\s+/g, " ").trim();
      const short = line.length > 66 ? line.slice(0, 63) + "..." : line;
      t += `    ${pad(grade, 7)} ${pad(role, 6)} ${short}${why ? "  <- " + why : ""}\n`;
    }
  }
  t += "\n";
  el.hidden = false;
  el.textContent += t;
}

// Approximate the characters ElevenLabs bills for one render: the spoken script with the
// [laugh] markers removed (they trigger the crowd clip, they are not voiced). [pause] and
// other tags are stripped/converted server-side, so this slightly over-counts. Turbo bills
// 0.5 credits per character, so credits ~= chars * 0.5.
function billableChars(script) {
  return String(script || "").replace(/\[laugh\]/gi, "").length;
}

// Why a punch is not a real LAUGH, from the critic's own flags (test mode only).
function punchWhy(p, grade) {
  if (grade === "LAUGH") return "";
  if (p.is_analogy) return "comparison only admired: make it break an assumption";
  if (p.is_variation) return "restates an earlier joke";
  if (p.breaks_assumption === false) return "no surprise";
  if (p.makes_sense === false) return "ambiguous, needs decoding";
  return "clever, not a real laugh";
}

// ---------- Helpers ----------
function progress(text, isErr, ok) {
  const el = document.getElementById("progress");
  el.hidden = false;
  el.textContent = text;
  el.className = "msg" + (isErr ? " err" : ok ? " ok" : "");
}
function filename(ext) {
  const name = (document.getElementById("name").value || "open-mic").trim().replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  return name + ext;
}
function triggerDownload(url, name) {
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
}
function showMsg(el, text, cls) {
  el.hidden = false;
  el.textContent = text;
  el.className = "msg" + (cls ? " " + cls : "");
}

// ---------- Publish to stage: pre-render the audio and push the set to the shared board ----------
// Anyone using the app can publish a set. The host runs the show from stage-list.html,
// where published sets appear newest-first and get played; voting opens there, not here.
const Stage = (function initStage() {
  const EVENT = (new URLSearchParams(location.search).get("e") || "tonight")
    .toLowerCase().replace(/[^a-z0-9-]/g, "") || "tonight";

  const card = document.getElementById("stage-card");
  if (!card) return { load() {} };
  const $ = (id) => document.getElementById(id);
  const sendBtn = $("stage-send");
  const state = $("stage-state"), msg = $("stage-msg");

  let current = null;      // the set being held
  let published = false;

  if (EVENT !== "tonight") {
    const link = document.getElementById("board-link");
    if (link) link.href = "leaderboard.html?e=" + encodeURIComponent(EVENT);
  }

  async function call(payload) {
    const res = await fetch("/api/stage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(Object.assign({ e: EVENT, password: getPassword() }, payload)),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "HTTP " + res.status);
    return data;
  }

  function render() {
    sendBtn.disabled = !current;
    sendBtn.textContent = published ? "Re-publish to stage" : "Send to stage";
    state.textContent = published ? "On the stage list · ready to perform" : "Not on the board yet";
    state.className = "stage-state" + (published ? " ready" : "");
  }

  function say(text, cls) {
    msg.hidden = !text;
    msg.textContent = text || "";
    msg.className = "msg" + (cls ? " " + cls : "");
  }

  // Send to Stage = publish. Pre-render the audio so stage playback is instant, then
  // push the set metadata and the audio to the shared board. No voting happens here.
  sendBtn.addEventListener("click", async () => {
    if (!current) return;
    sendBtn.disabled = true;
    sendBtn.textContent = "Publishing…";
    say("Rendering audio and publishing…", "");
    try {
      const persona = personaByKey(current.voiceKey);
      if (!persona) throw new Error("this set's voice is no longer configured");
      const scriptText = (setOutput.value || current.script || "").trim(); // honor [laugh]/edits in the box
      const { blob } = await getRenderedAudio(scriptText, persona); // reuse the Play render if unchanged
      await call({
        a: "register",
        set: {
          id: current.id,
          name: current.name,
          voiceName: current.voiceLabel,
          voiceKey: current.voiceKey,
          script: scriptText,
          criticOverall: typeof current.overall === "number" ? current.overall : null,
          criticPass: !!current.pass,
        },
        // Rich labeled record for the feedback corpus (stored out of the polled board path).
        example: {
          brief: current.brief || "",
          modelScript: current.script || "",
          edited: scriptText !== (current.script || "").trim(),
          card: current.card || null,
        },
      });
      const up = await fetch(
        `/api/stage?a=putaudio&e=${encodeURIComponent(EVENT)}&setId=${encodeURIComponent(current.id)}`,
        { method: "POST", headers: { "content-type": blob.type || "audio/wav", "x-openmic-password": getPassword() }, body: blob },
      );
      if (!up.ok) throw new Error((await up.text()) || "audio upload failed");
      published = true;
      say("Published to the stage list.", "ok");
    } catch (err) {
      say(err.message === "unauthorized"
        ? "The event password was rejected. Reload and re-enter it."
        : "Could not publish: " + err.message, "err");
    } finally {
      render();
    }
  });

  return {
    load(entry) {
      current = entry;
      published = false;
      say("");
      render();
    },
  };
})();

// ---------- Performance visualizer: the AI comic's face ----------
// The face itself is drawn by face-viz.js (shared with stage-list.js); this wires it to
// the studio player, fullscreen, and the video download.
(function initVisualizer() {
  const player = document.getElementById("player");
  const wrap = document.getElementById("viz-wrap");
  const canvas = document.getElementById("viz");
  const fullBtn = document.getElementById("viz-full");
  const performBtn = document.getElementById("perform");
  if (!player || !canvas || !wrap) return;

  let audioCtx = null, analyser = null, srcNode = null, raf = null;
  let mediaDest = null, recorder = null;
  const face = window.createComicFace(canvas); // drawing lives in face-viz.js, shared with the stage list

  function ensureGraph() {
    if (audioCtx) return true;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.8;
      srcNode = audioCtx.createMediaElementSource(player); // once per element, ever
      srcNode.connect(analyser);
      analyser.connect(audioCtx.destination); // keep the sound audible
      mediaDest = audioCtx.createMediaStreamDestination(); // audio track for the video capture
      analyser.connect(mediaDest);
      return true;
    } catch (e) {
      audioCtx = null;
      return false;
    }
  }

  function resize() {
    const r = wrap.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(2, Math.round((r.width || 640) * dpr));
    canvas.height = Math.max(2, Math.round((r.height || 360) * dpr));
  }

  function draw() {
    raf = requestAnimationFrame(draw);
    face.draw(analyser);
  }

  function activate() {
    ensureGraph();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    wrap.hidden = false;
    resize();
    if (!raf) draw();
  }

  if (performBtn) performBtn.addEventListener("click", activate);
  player.addEventListener("play", activate);

  fullBtn.addEventListener("click", () => {
    const inFs = document.fullscreenElement || document.webkitFullscreenElement;
    if (inFs) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      (wrap.requestFullscreen || wrap.webkitRequestFullscreen).call(wrap);
    }
  });
  const onFsChange = () => setTimeout(resize, 60);
  document.addEventListener("fullscreenchange", onFsChange);
  document.addEventListener("webkitfullscreenchange", onFsChange);
  window.addEventListener("resize", () => { if (!wrap.hidden) resize(); });

  // ---------- Download the visualizer as video (canvas + audio) ----------
  const recordBtn = document.getElementById("record-video");
  const recMsg = document.getElementById("perform-msg");
  const recLabel = recordBtn ? recordBtn.textContent : "Download video";

  // Enable the video download once real playback has happened (audio is loaded).
  player.addEventListener("playing", () => { if (recordBtn) recordBtn.disabled = false; });

  async function recordVideo() {
    if (!ensureGraph() || !window.MediaRecorder) {
      if (recMsg) showMsg(recMsg, "Video recording needs a Chromium browser (Chrome or Edge).", "err");
      return;
    }
    if (audioCtx.state === "suspended") await audioCtx.resume();
    wrap.hidden = false;
    resize();
    if (!raf) draw();

    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find((tp) => MediaRecorder.isTypeSupported(tp));
    if (!mime) {
      if (recMsg) showMsg(recMsg, "This browser can't record video. Try Chrome.", "err");
      return;
    }

    // Combine the live canvas (video) with the web-audio graph (audio).
    const vstream = canvas.captureStream(30);
    const mixed = new MediaStream([
      ...vstream.getVideoTracks(),
      ...mediaDest.stream.getAudioTracks(),
    ]);

    const chunks = [];
    recorder = new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: 6000000 });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      try { analyser.connect(audioCtx.destination); } catch (e) {} // un-mute the speakers
      window.__openmicRecording = false; // the replay is over; 'ended' can auto-open again
      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      triggerDownload(url, filename(".webm"));
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      if (recMsg) showMsg(recMsg, "Video downloaded (.webm).", "ok");
      if (recordBtn) { recordBtn.disabled = false; recordBtn.textContent = recLabel; }
    };

    // Record exactly one pass: stop when the audio finishes.
    const stopOnEnd = () => {
      player.removeEventListener("ended", stopOnEnd);
      if (recorder && recorder.state !== "inactive") recorder.stop();
    };
    player.addEventListener("ended", stopOnEnd);

    // Tell the host controls this playthrough is a capture, not a performance, so
    // the 'ended' handler does not open audience voting for it.
    window.__openmicRecording = true;
    if (recordBtn) { recordBtn.disabled = true; recordBtn.textContent = "Recording…"; }
    if (recMsg) showMsg(recMsg, "Recording silently from the loaded audio — no new render, no credits. Please wait…", "");
    try {
      player.pause();
      player.currentTime = 0;
      try { analyser.disconnect(audioCtx.destination); } catch (e) {} // silent capture; the .webm audio comes from mediaDest
      recorder.start();
      await player.play();
    } catch (e) {
      try { analyser.connect(audioCtx.destination); } catch (e2) {} // restore the speakers on failure
      window.__openmicRecording = false; // onstop may never fire if start() itself threw
      player.removeEventListener("ended", stopOnEnd);
      if (recorder && recorder.state !== "inactive") recorder.stop();
      if (recordBtn) { recordBtn.disabled = false; recordBtn.textContent = recLabel; }
      if (recMsg) showMsg(recMsg, "Couldn't record: " + e.message, "err");
    }
  }

  if (recordBtn) recordBtn.addEventListener("click", recordVideo);
})();
