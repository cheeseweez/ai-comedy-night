"use strict";

// Host stage list. Shows every published set newest-first, plays the pre-rendered
// audio instantly, and opens a 2-minute vote when the set finishes.
const EVENT = (new URLSearchParams(location.search).get("e") || "tonight")
  .toLowerCase().replace(/[^a-z0-9-]/g, "") || "tonight";
const VOTE_SECONDS = 120;
const PW_KEY = "openmic_pw";
function getPassword() { return sessionStorage.getItem(PW_KEY) || ""; }

// ---------- password gate ----------
const gate = document.getElementById("gate");
const gateErr = document.getElementById("gate-err");
const gateGo = document.getElementById("gate-go");
function openGate() { gate.classList.remove("hidden"); }
function closeGate() { gate.classList.add("hidden"); }
gateGo.addEventListener("click", async () => {
  const v = document.getElementById("gate-input").value.trim();
  if (!v) return;
  gateErr.hidden = true;
  gateGo.disabled = true;
  const label = gateGo.textContent;
  gateGo.textContent = "Checking…";
  try {
    const r = await fetch("/api/auth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: v }),
    });
    if (r.ok) { sessionStorage.setItem(PW_KEY, v); closeGate(); refresh(); }
    else { gateErr.textContent = "That password is not right."; gateErr.hidden = false; }
  } catch (e) {
    gateErr.textContent = "Network error. Try again.";
    gateErr.hidden = false;
  } finally {
    gateGo.disabled = false;
    gateGo.textContent = label;
  }
});
document.getElementById("gate-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") gateGo.click();
});
if (getPassword()) closeGate(); else openGate();

if (EVENT !== "tonight") {
  const link = document.getElementById("board-link");
  if (link) link.href = "leaderboard.html?e=" + encodeURIComponent(EVENT);
  const arc = document.getElementById("archive-link");
  if (arc) arc.href = "archive.html?e=" + encodeURIComponent(EVENT);
}

// ---------- state ----------
const listEl = document.getElementById("stage-list");
const player = document.getElementById("stage-player");
const msg = document.getElementById("stage-msg");
let live = null, skew = 0, lastSets = [], playingId = null, lastAudioUrl = null;
let openFeedbackId = null;      // which set's written notes are expanded
const feedbackCache = {};       // setId -> [{text, laugh, cringe, ts}]

function say(text, cls) {
  msg.hidden = !text;
  msg.textContent = text || "";
  msg.className = "msg" + (cls ? " " + cls : "");
}

async function post(payload) {
  const r = await fetch("/api/stage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(Object.assign({ e: EVENT, password: getPassword() }, payload)),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.error || "HTTP " + r.status);
  return d;
}

async function refresh() {
  if (!getPassword()) return;
  try {
    const r = await fetch(`/api/stage?a=board&e=${encodeURIComponent(EVENT)}`, { cache: "no-store" });
    const d = await r.json();
    skew = (d.now || Date.now()) - Date.now(); // add to Date.now() for server time
    live = d.live || null;
    lastSets = Array.isArray(d.sets) ? d.sets : [];
    renderList();
  } catch (e) { /* keep the last known list */ }
}

// ---------- the comic's face ----------
// The same audio-reactive face as the studio's Perform step (drawn by face-viz.js).
// It appears above the player while a set performs; Full screen puts it on the projector.
const vizWrap = document.getElementById("viz-wrap");
const vizCanvas = document.getElementById("viz");
const vizName = document.getElementById("viz-name");
const face = window.createComicFace(vizCanvas);
let audioCtx = null, analyser = null, faceRaf = 0;
function ensureAnalyser() {
  // Must run inside the Play click so the browser lets the audio context start.
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = new Ctx();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.8;
    audioCtx.createMediaElementSource(player).connect(analyser);
    analyser.connect(audioCtx.destination);
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}
function sizeViz() {
  const r = vizWrap.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  vizCanvas.width = Math.max(2, Math.round((r.width || 640) * dpr));
  vizCanvas.height = Math.max(2, Math.round((r.height || 360) * dpr));
}
function showFace(s) {
  vizName.textContent = `${s.name || "Untitled"} · ${s.voiceName || ""}`;
  vizWrap.hidden = false;
  sizeViz();
  cancelAnimationFrame(faceRaf);
  const loop = () => { faceRaf = requestAnimationFrame(loop); face.draw(analyser); };
  loop();
}
function stopFace() {
  cancelAnimationFrame(faceRaf);
  faceRaf = 0;
  vizWrap.hidden = true;
  if (document.fullscreenElement === vizWrap) document.exitFullscreen().catch(() => {});
}
document.getElementById("viz-full").addEventListener("click", () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if (vizWrap.requestFullscreen) vizWrap.requestFullscreen().catch(() => {});
});
document.addEventListener("fullscreenchange", () => setTimeout(() => { if (!vizWrap.hidden) sizeViz(); }, 60));
window.addEventListener("resize", () => { if (!vizWrap.hidden) sizeViz(); });

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function renderList() {
  const ordered = [...lastSets].sort((a, b) => (b.registeredAt || 0) - (a.registeredAt || 0));
  listEl.innerHTML = "";
  if (!ordered.length) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = "No sets published yet. They appear here the moment someone hits Send to Stage.";
    listEl.appendChild(p);
    return;
  }
  const votingOpen = !!(live && live.open && (!live.closesAt || Date.now() + skew < live.closesAt));
  for (const s of ordered) {
    const row = document.createElement("div");
    row.className = "stage-item" + (playingId === s.id ? " playing" : "");

    const meta = document.createElement("div");
    meta.className = "si-meta";
    const name = document.createElement("div");
    name.className = "si-name";
    name.textContent = s.name || "Untitled";
    const sub = document.createElement("div");
    sub.className = "si-sub";
    const score = typeof s.criticOverall === "number" ? `${s.criticOverall}/10` : "—";
    let line = `${fmtTime(s.registeredAt)} · ${s.voiceName || "?"} · critic ${score}`;
    if (s.tally && s.tally.n) line += ` · heat ${s.tally.heat}`;
    sub.textContent = line;
    meta.appendChild(name);
    meta.appendChild(sub);

    const actions = document.createElement("div");
    actions.className = "si-actions";
    const votingThis = votingOpen && live.activeSetId === s.id;
    const btn = document.createElement("button");
    if (votingThis) {
      const left = Math.max(0, Math.ceil((live.closesAt - (Date.now() + skew)) / 1000));
      btn.className = "ghost";
      btn.textContent = `Voting · ${left}s`;
      btn.disabled = true;
    } else {
      btn.className = "primary";
      btn.textContent = playingId === s.id ? "Playing…" : "Play";
      btn.disabled = votingOpen; // one set at a time; wait for the open vote to finish
      btn.addEventListener("click", () => playSet(s));
    }
    actions.appendChild(btn);

    const fbBtn = document.createElement("button");
    fbBtn.className = "ghost";
    fbBtn.textContent = openFeedbackId === s.id ? "Hide notes" : "Feedback";
    fbBtn.addEventListener("click", () => {
      openFeedbackId = openFeedbackId === s.id ? null : s.id;
      renderList();
    });
    actions.appendChild(fbBtn);

    row.appendChild(meta);
    row.appendChild(actions);

    if (openFeedbackId === s.id) {
      const panel = document.createElement("div");
      panel.className = "si-feedback";
      row.appendChild(panel);
      if (feedbackCache[s.id]) renderFeedbackPanel(s.id, panel); // instant from cache, no flicker
      loadFeedback(s.id, panel);                                 // then refresh
    }
    listEl.appendChild(row);
  }
}

// ---------- feedback (the room's written notes for the comic; host-only) ----------
async function loadFeedback(setId, panel) {
  if (!feedbackCache[setId]) panel.textContent = "Loading…";
  try {
    const r = await fetch(`/api/stage?a=feedback&e=${encodeURIComponent(EVENT)}&setId=${encodeURIComponent(setId)}`, {
      headers: { "x-openmic-password": getPassword() },
      cache: "no-store",
    });
    const d = await r.json();
    feedbackCache[setId] = (d && d.feedback) || [];
  } catch (e) { /* keep whatever we had */ }
  if (openFeedbackId === setId) renderFeedbackPanel(setId, panel);
}
function renderFeedbackPanel(setId, panel) {
  const items = feedbackCache[setId] || [];
  panel.innerHTML = "";
  if (!items.length) { panel.textContent = "No written notes yet."; return; }
  for (const it of items) {
    const line = document.createElement("div");
    line.className = "fb-line";
    const sc = document.createElement("span");
    sc.className = "fb-score";
    sc.textContent = `L${it.laugh}/C${it.cringe}`;
    const tx = document.createElement("span");
    tx.className = "fb-text";
    tx.textContent = it.text;
    line.appendChild(sc);
    line.appendChild(tx);
    panel.appendChild(line);
  }
}

async function playSet(s) {
  say(`Loading “${s.name}”…`, "");
  ensureAnalyser();
  try {
    const r = await fetch(`/api/stage?a=audio&e=${encodeURIComponent(EVENT)}&setId=${encodeURIComponent(s.id)}`, { cache: "no-store" });
    if (!r.ok) throw new Error("audio not found (was the set published from a device that finished rendering?)");
    const blob = await r.blob();
    if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
    lastAudioUrl = URL.createObjectURL(blob);
    player.src = lastAudioUrl;
    playingId = s.id;
    renderList();
    showFace(s);
    await player.play();
    say(`Performing “${s.name}”. Voting opens for 2 minutes when it ends.`, "ok");
  } catch (e) {
    playingId = null;
    stopFace();
    say("Could not play: " + e.message, "err");
    renderList();
  }
}

// When the set finishes, open the audience vote for 2 minutes.
player.addEventListener("ended", async () => {
  stopFace();
  if (!playingId) return;
  const id = playingId;
  playingId = null;
  try {
    await post({ a: "open", setId: id, seconds: VOTE_SECONDS });
    say("Voting is open for 2 minutes. Tell the room to scan the QR.", "ok");
  } catch (e) {
    say("Could not open voting: " + e.message, "err");
  }
  refresh();
});

// Poll the board; tick the countdown between polls without re-fetching.
setInterval(refresh, 4000);
setInterval(() => { if (live && live.open) renderList(); }, 1000);
refresh();
