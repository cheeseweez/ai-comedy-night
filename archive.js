"use strict";
// Host-only review of past shows. Every set sent to stage is saved durably by date
// (archive/{event}/{date}/{setId} on the server) and is never cleared by the nightly
// reset. This page is read-only — it never touches live board state.
const EVENT = (new URLSearchParams(location.search).get("e") || "tonight")
  .toLowerCase().replace(/[^a-z0-9-]/g, "") || "tonight";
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
    if (r.ok) { sessionStorage.setItem(PW_KEY, v); closeGate(); loadDates(); }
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

if (EVENT !== "tonight") {
  const link = document.getElementById("stage-link");
  if (link) link.href = "stage-list.html?e=" + encodeURIComponent(EVENT);
}

// ---------- data ----------
const dateSelect = document.getElementById("date-select");
const listEl = document.getElementById("archive-list");
const countEl = document.getElementById("arc-count");
const player = document.getElementById("arc-player");
const downloadBtn = document.getElementById("arc-download");
let lastAudioUrl = null;
let currentDate = null;   // the date currently shown
let currentSets = [];     // its sets, for the JSON download

async function get(action, params) {
  const qs = new URLSearchParams(Object.assign({ a: action, e: EVENT }, params || ""));
  const r = await fetch(`/api/stage?${qs}`, { headers: { "x-openmic-password": getPassword() }, cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.error || "HTTP " + r.status);
  return d;
}

async function loadDates() {
  try {
    const d = await get("archivedates");
    const dates = d.dates || [];
    dateSelect.innerHTML = "";
    if (!dates.length) {
      listEl.innerHTML = "<p class='hint'>No past shows saved yet. Sets appear here after they're sent to stage.</p>";
      return;
    }
    for (const dt of dates) {
      const opt = document.createElement("option");
      opt.value = dt; opt.textContent = dt;
      dateSelect.appendChild(opt);
    }
    loadDate(dates[0]);
  } catch (e) {
    listEl.innerHTML = `<p class='hint'>Could not load dates: ${escapeHtml(e.message)}</p>`;
  }
}
dateSelect.addEventListener("change", () => loadDate(dateSelect.value));

if (downloadBtn) {
  downloadBtn.addEventListener("click", () => {
    if (!currentDate || !currentSets.length) return;
    const payload = { event: EVENT, date: currentDate, exportedAt: Date.now(), sets: currentSets };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `open-mic-data-${EVENT}-${currentDate}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function escapeHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function loadDate(date) {
  listEl.innerHTML = "<p class='hint'>Loading…</p>";
  try {
    const d = await get("archive", { date });
    const sets = d.sets || [];
    currentDate = date;
    currentSets = sets;
    countEl.textContent = `${sets.length} set${sets.length === 1 ? "" : "s"}`;
    listEl.innerHTML = "";
    if (!sets.length) { listEl.innerHTML = "<p class='hint'>No sets on this date.</p>"; return; }
    for (const s of sets) listEl.appendChild(renderSet(s));
  } catch (e) {
    listEl.innerHTML = `<p class='hint'>Could not load: ${escapeHtml(e.message)}</p>`;
  }
}

function renderSet(s) {
  const item = document.createElement("div");
  item.className = "arc-item";

  const top = document.createElement("div");
  top.className = "arc-top";
  const left = document.createElement("div");
  const name = document.createElement("div");
  name.className = "arc-name";
  name.textContent = s.name || "Untitled";
  const sub = document.createElement("div");
  sub.className = "arc-sub";
  const critic = typeof s.criticOverall === "number" ? `${s.criticOverall}/10` : "—";
  let line = `${fmtTime(s.registeredAt)} · ${s.voiceName || "?"} · critic ${critic}`;
  if (s.tally && s.tally.n) line += ` · heat ${s.tally.heat} (L${s.tally.laugh}/C${s.tally.cringe}, ${s.tally.n} votes)`;
  sub.textContent = line;
  left.appendChild(name);
  left.appendChild(sub);
  top.appendChild(left);

  const play = document.createElement("button");
  play.className = "ghost";
  play.textContent = "Play";
  play.addEventListener("click", () => playSet(s, play));
  top.appendChild(play);
  item.appendChild(top);

  if (s.edited) {
    const ed = document.createElement("div");
    ed.className = "arc-edited";
    ed.textContent = "edited from the model's draft before publishing";
    item.appendChild(ed);
  }

  const script = document.createElement("div");
  script.className = "arc-script";
  script.textContent = s.publishedScript || s.modelScript || "(no script)";
  item.appendChild(script);

  const notes = (s.feedback || []).filter((f) => f && f.text);
  if (notes.length) {
    const fb = document.createElement("div");
    fb.className = "arc-fb";
    const h = document.createElement("div");
    h.textContent = `Audience notes (${notes.length}):`;
    fb.appendChild(h);
    for (const f of notes) {
      const row = document.createElement("div");
      row.className = "fb-line";
      const sc = document.createElement("span");
      sc.className = "fb-score";
      sc.textContent = `L${f.laugh}/C${f.cringe}`;
      const tx = document.createElement("span");
      tx.textContent = f.text;
      row.appendChild(sc);
      row.appendChild(tx);
      fb.appendChild(row);
    }
    item.appendChild(fb);
  }
  return item;
}

async function playSet(s, btn) {
  const label = btn.textContent;
  btn.textContent = "Loading…";
  try {
    const r = await fetch(`/api/stage?a=audio&e=${encodeURIComponent(EVENT)}&setId=${encodeURIComponent(s.id)}`, { cache: "no-store" });
    if (!r.ok) throw new Error("audio not saved for this set");
    const blob = await r.blob();
    if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
    lastAudioUrl = URL.createObjectURL(blob);
    player.src = lastAudioUrl;
    player.hidden = false;
    await player.play();
  } catch (e) {
    alert("Could not play: " + e.message);
  } finally {
    btn.textContent = label;
  }
}

if (getPassword()) { closeGate(); loadDates(); } else { openGate(); }
