"use strict";
// vote.js — the audience's phone. Two taps and a send.
//
// It polls ?a=live (a read-only endpoint) rather than the board, so sixty phones
// polling at once never touch board state. Voting for a given set is allowed until
// the server's clock says otherwise; the server is the authority, the countdown here
// is only so the room can see the window shrinking.

const POLL_MS = 2000;
const params = new URLSearchParams(location.search);
const EVENT = (params.get("e") || "tonight").toLowerCase().replace(/[^a-z0-9-]/g, "") || "tonight";

// Stable per-device id: one phone, one vote per set. Cleared cookies means a new
// voter, which is the right trade for a gallery where nobody logs in.
function voterId() {
  let v = "";
  try { v = localStorage.getItem("openmic_voter") || ""; } catch (e) {}
  if (!/^[a-z0-9]{6,24}$/.test(v)) {
    v = (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 16);
    try { localStorage.setItem("openmic_voter", v); } catch (e) {}
  }
  return v;
}
const VOTER = voterId();

const $ = (id) => document.getElementById(id);
const el = {
  idle: $("idle"), idleBig: $("idle-big"), idleSub: $("idle-sub"),
  ballot: $("ballot"), foot: $("foot"),
  who: $("who"), voice: $("voice"),
  clock: $("clock"), clockFill: $("clock-fill"),
  send: $("send"), note: $("note"),
  feedback: $("feedback"), fbCount: $("fb-count"),
};

// Live character counter on the optional feedback note.
function updateFbCount() {
  if (el.fbCount && el.feedback) el.fbCount.textContent = String(el.feedback.value.length);
}
if (el.feedback) el.feedback.addEventListener("input", updateFbCount);

// The laugh words are the critic's own ladder (nothing / smirk / laugh), so the room
// is scoring on the same scale the AI critic uses. All five must fit one line on a
// narrow phone, so keep them short.
const FACES = {
  laugh:  [["😐", "Nothing"], ["🙂", "Smirk"], ["😄", "Laugh"], ["😂", "Loud"], ["💀", "Dead"]],
  cringe: [["😌", "None"], ["😬", "A bit"], ["🫣", "Oof"], ["🙈", "Rough"], ["☠️", "Help"]],
};

const picked = { laugh: 0, cringe: 0 };
let activeId = null;   // the set the ballot is currently bound to
let votedFor = null;   // the set id this phone has already sent
let closesAt = 0;
let openedAt = 0;
let skewMs = 0;        // server clock minus device clock

// ---------- build the two 1-5 scales ----------
function buildScale(cat) {
  const wrap = $("scale-" + cat);
  wrap.innerHTML = "";
  FACES[cat].forEach(([face, word], i) => {
    const n = i + 1;
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", `${cat} ${n} of 5: ${word}`);
    b.innerHTML = `<span class="face">${face}</span><span>${word}</span>`;
    b.addEventListener("click", () => {
      picked[cat] = n;
      [...wrap.children].forEach((c, j) => c.setAttribute("aria-pressed", String(j === i)));
      if (navigator.vibrate) navigator.vibrate(8);
      refreshSend();
    });
    wrap.appendChild(b);
  });
}
buildScale("laugh");
buildScale("cringe");

function clearPicks() {
  picked.laugh = 0;
  picked.cringe = 0;
  ["laugh", "cringe"].forEach((cat) =>
    [...$("scale-" + cat).children].forEach((c) => c.setAttribute("aria-pressed", "false")));
}

function refreshSend() {
  if (votedFor === activeId) return;
  const ready = picked.laugh > 0 && picked.cringe > 0;
  el.send.disabled = !ready;
  el.send.textContent = ready ? "Send it" : "Pick both to vote";
}

function note(text, cls) {
  el.note.textContent = text || "";
  el.note.className = "v-note" + (cls ? " " + cls : "");
}

// ---------- views ----------
function showIdle(big, sub) {
  el.idle.hidden = false;
  el.idleBig.textContent = big;
  el.idleSub.textContent = sub;
  el.ballot.hidden = true;
  el.foot.hidden = true;
}

function showBallot(set) {
  el.idle.hidden = true;
  el.ballot.hidden = false;
  el.foot.hidden = false;
  el.who.textContent = set.name || "Untitled";
  el.voice.textContent = set.voiceName || "";
}

function showVoted(set) {
  el.idle.hidden = false;
  el.ballot.hidden = true;
  el.foot.hidden = true;
  el.idle.classList.add("v-thanks");
  el.idleBig.textContent = "Vote counted";
  el.idleSub.innerHTML =
    `You gave <b>${escapeHtml(set && set.name ? set.name : "that set")}</b> ` +
    `laugh ${picked.laugh}, cringe ${picked.cringe}. ` +
    `Change it any time before the window closes.`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- countdown ----------
setInterval(() => {
  if (el.ballot.hidden || !closesAt) return;
  const now = Date.now() + skewMs;
  const total = Math.max(1, closesAt - openedAt);
  const left = Math.max(0, closesAt - now);
  el.clockFill.style.width = (left / total) * 100 + "%";
  el.clock.classList.toggle("urgent", left < 10000);
  if (left <= 0 && votedFor !== activeId) {
    showIdle("Time's up", "That window closed. Hang tight for the next comic.");
  }
}, 900);

// ---------- send ----------
el.send.addEventListener("click", async () => {
  if (!activeId || !picked.laugh || !picked.cringe) return;
  el.send.disabled = true;
  const label = el.send.textContent;
  el.send.textContent = "Sending…";
  try {
    const res = await fetch("/api/stage", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        a: "vote", e: EVENT, setId: activeId, voterId: VOTER,
        laugh: picked.laugh, cringe: picked.cringe,
        feedback: el.feedback ? el.feedback.value.slice(0, 250) : "",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      // "closed"/"stale" mean the room moved on; anything else is worth retrying.
      const why = data.error === "closed" ? "That window just closed."
        : data.error === "stale" ? "The next comic is already up."
        : "Could not send. Try again.";
      note(why, "err");
      el.send.disabled = false;
      el.send.textContent = label;
      return;
    }
    votedFor = activeId;
    if (navigator.vibrate) navigator.vibrate([12, 40, 18]);
    showVoted(lastSet);
    note("");
  } catch (err) {
    note("No signal. Try again.", "err");
    el.send.disabled = false;
    el.send.textContent = label;
  }
});

// ---------- poll ----------
let lastSet = null;
let failures = 0;

async function poll() {
  try {
    const res = await fetch(`/api/stage?a=live&e=${encodeURIComponent(EVENT)}`, { cache: "no-store" });
    const d = await res.json();
    failures = 0;
    skewMs = (d.now || Date.now()) - Date.now();

    if (!d.open || !d.set) {
      // Keep the confirmation on screen rather than yanking it back to "waiting".
      if (!(votedFor && votedFor === activeId)) {
        el.idle.classList.remove("v-thanks");
        showIdle("Waiting for the next comic", "Keep this page open. Voting opens the second a set ends.");
      }
      return;
    }

    if (d.set.id !== activeId) {
      // New comic on stage: fresh ballot, fresh picks.
      activeId = d.set.id;
      votedFor = null;
      clearPicks();
      if (el.feedback) el.feedback.value = "";
      updateFbCount();
      el.idle.classList.remove("v-thanks");
      note("");
    }
    lastSet = d.set;
    closesAt = d.closesAt;
    openedAt = d.openedAt || (d.closesAt - 120000);
    if (votedFor === activeId) showVoted(lastSet);
    else { showBallot(d.set); refreshSend(); }
  } catch (err) {
    if (++failures === 3) note("Trouble reaching the stage. Still trying…", "err");
  }
}

poll();
setInterval(poll, POLL_MS);
// A phone that was asleep through a whole set should catch up the instant it wakes.
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
