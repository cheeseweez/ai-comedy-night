"use strict";
// leaderboard.js — the projected screen. Polls the board, renders the ranking,
// and carries the QR code the room scans to vote.
//
// This page is the ONLY client that hits ?a=board, which is also the endpoint that
// freezes a finished set's tally. Keeping that to one screen keeps the board
// single-writer. If the projector is closed, nothing breaks: the next board poll
// (whenever it happens) does the freeze.

const POLL_MS = 1500;
const params = new URLSearchParams(location.search);
const EVENT = (params.get("e") || "tonight").toLowerCase().replace(/[^a-z0-9-]/g, "") || "tonight";

const $ = (id) => document.getElementById(id);
let skewMs = 0;
let live = null;
let failures = 0;

// ---------- QR ----------
// Rendered once from the vendored generator, so nothing is fetched at showtime.
(function renderQR() {
  const url = new URL("vote.html", location.href);
  if (EVENT !== "tonight") url.searchParams.set("e", EVENT);
  const shown = url.href.replace(/^https?:\/\//, "");
  $("qr-url").textContent = shown;
  try {
    const qr = qrcode(0, "M"); // type 0 = auto-size to fit, M = 15% error correction
    qr.addData(url.href);
    qr.make();
    $("qr").innerHTML = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true });
  } catch (e) {
    // Never leave the room without a way in: the URL text is the fallback.
    $("qr").innerHTML = "";
    $("qr-url").textContent = shown;
  }
})();

// ---------- helpers ----------
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const slugClass = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-");

function fmtWindowLeft(sets, clearsAt) {
  const setsStr = `${sets.length} set${sets.length === 1 ? "" : "s"}`;
  if (!clearsAt) return "clears every midnight";
  const left = Math.max(0, clearsAt - (Date.now() + skewMs));
  const hrs = Math.floor(left / 3600000);
  const mins = Math.floor((left % 3600000) / 60000);
  const t = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  return `${setsStr} · clears at midnight (in ${t})`;
}

// ---------- now-voting panel ----------
function renderNow(d) {
  const now = $("now");
  const l = d.live || {};
  const activeSet = l.activeSetId ? d.sets.find((s) => s.id === l.activeSetId) : null;
  if (!l.open || !activeSet) {
    now.hidden = true;
    live = null;
    return;
  }
  live = { openedAt: l.openedAt, closesAt: l.closesAt };
  now.hidden = false;
  now.classList.add("live");
  $("now-who").textContent = activeSet.name || "Untitled";
  $("now-voice").textContent = activeSet.voiceName || "";

  const t = l.tally || activeSet.tally;
  const n = t ? t.n : 0;
  $("now-votes").textContent = n;
  // Bars stay empty until the vote is meaningful, so one early vote does not
  // slam the bar to 100 in front of the room.
  const show = t && n > 0;
  $("now-laugh-bar").style.width = (show ? t.laugh : 0) + "%";
  $("now-cringe-bar").style.width = (show ? t.cringe : 0) + "%";
  $("now-laugh-n").textContent = show ? t.laugh : "—";
  $("now-cringe-n").textContent = show ? t.cringe : "—";
  $("now-tag").textContent = n === 0 ? "Voting open · no votes yet" : "Voting now";
}

// The countdown ticks locally between polls so the bar moves smoothly.
setInterval(() => {
  if (!live) return;
  const nowMs = Date.now() + skewMs;
  const total = Math.max(1, live.closesAt - live.openedAt);
  const left = Math.max(0, live.closesAt - nowMs);
  $("now-clock").style.width = (left / total) * 100 + "%";
  $("now").classList.toggle("urgent", left < 10000);
}, 250);

// ---------- ranked rows ----------
function renderRows(d) {
  const rows = $("rows");
  const activeId = d.live && d.live.open ? d.live.activeSetId : null;
  $("empty").hidden = d.sets.length > 0;

  rows.innerHTML = d.sets.map((s, i) => {
    const t = s.tally;
    const ranked = t && !t.provisional;
    const rankLabel = ranked ? String(i + 1) : "·";
    const critic = typeof s.criticOverall === "number" ? Math.round(s.criticOverall * 10) : null;
    const gap = ranked && critic !== null ? t.heat - critic : null;

    const chips = [];
    if (ranked) chips.push(`<span class="chip q-${slugClass(t.quadrant)}">${esc(t.quadrant)}</span>`);
    if (t && t.divisive) chips.push(`<span class="chip divisive">Divisive</span>`);
    if (s.voiceName) chips.push(`<span class="chip">${esc(s.voiceName)}</span>`);
    if (t) chips.push(`<span class="chip">${t.n} vote${t.n === 1 ? "" : "s"}</span>`);

    const bars = t
      ? `<div class="mini laugh"><span class="k">Laugh</span><span class="t"><i style="width:${t.n ? t.laugh : 0}%"></i></span><span class="v">${t.n ? t.laugh : "—"}</span></div>
         <div class="mini cringe"><span class="k">Cringe</span><span class="t"><i style="width:${t.n ? t.cringe : 0}%"></i></span><span class="v">${t.n ? t.cringe : "—"}</span></div>`
      : `<div class="mini"><span class="k">On deck</span><span class="t"></span><span class="v"></span></div>`;

    const heatCell = ranked
      ? `<div class="r-heat">${t.heat}<span class="unit">heat</span></div>`
      : `<div class="r-heat" style="color:var(--faint);font-size:clamp(12px,1.5vmin,20px)">${
          t && t.n ? `${t.n}/${d.minVotes} votes` : "awaiting votes"}</div>`;

    const criticCell = critic === null
      ? `<div class="r-vs">no critic score</div>`
      : gap === null
        ? `<div class="r-vs">critic <b>${critic}</b></div>`
        : `<div class="r-vs">critic <b>${critic}</b> · <span class="${gap >= 0 ? "up" : "down"}">${
            gap >= 0 ? "+" : ""}${gap}</span></div>`;

    const cls = ["row"];
    if (s.id === activeId) cls.push("voting");
    else if (ranked && i === 0) cls.push("top");
    if (!ranked) cls.push("pending");

    return `<div class="${cls.join(" ")}">
      <div class="r-rank">${rankLabel}</div>
      <div>
        <div class="r-name">${esc(s.name)}</div>
        <div class="r-sub">${chips.join("")}</div>
      </div>
      <div class="r-bars">${bars}</div>
      <div class="r-critic">${heatCell}${criticCell}</div>
    </div>`;
  }).join("");
}

// ---------- awards ----------
const AWARD_LABELS = {
  headliner: "Headliner",
  criticsPick: "Critic's pick",
  roomOverruled: "Room overruled the machine",
  mostCringe: "Most cringe",
};

function renderAwards(a) {
  const keys = Object.keys(AWARD_LABELS).filter((k) => a && a[k]);
  $("awards").hidden = keys.length === 0;
  $("awards-list").innerHTML = keys.map((k) =>
    `<div class="award ${k}">
       <div class="t">${AWARD_LABELS[k]}</div>
       <div class="n">${esc(a[k].name)}</div>
       <div class="d">${esc(a[k].note)}</div>
     </div>`).join("");
}

// ---------- poll ----------
async function poll() {
  try {
    const res = await fetch(`/api/stage?a=board&e=${encodeURIComponent(EVENT)}`, { cache: "no-store" });
    const d = await res.json();
    if (!d.ok) throw new Error(d.error || "board error");
    failures = 0;
    $("err").hidden = true;
    skewMs = (d.now || Date.now()) - Date.now();
    $("window-note").textContent = fmtWindowLeft(d.sets, d.clearsAt);
    renderNow(d);
    renderRows(d);
    renderAwards(d.awards);
  } catch (e) {
    // Keep the last good frame on the projector; only whisper the error.
    if (++failures >= 3) {
      $("err").hidden = false;
      $("err").textContent = "reconnecting…";
    }
  }
}

poll();
setInterval(poll, POLL_MS);
