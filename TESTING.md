# Open MIC — Full End-to-End Test Plan

Run this against the **deployed** site (`https://ai-comedy-night.netlify.app`) before an event.
The stage/voting board uses Netlify Blobs, which only behaves fully in production, so local
`npm run dev` is not a substitute for the show-loop sections. Budget ~60 minutes.

Mark each box. Anything that fails, note the screen + console error and fix before the show.

---

## 0. Preconditions

- [ ] `netlify deploy --build --prod` has run and reports success.
- [ ] All four env vars are set on Netlify: `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `EVENT_PASSWORD`, `ELEVENLABS_MODEL`.
- [ ] `ELEVENLABS_MODEL` is the one you intend to run the show on (`eleven_turbo_v2_5` = 0.5 credits/char; `eleven_multilingual_v2` = 1 credit/char, warmer, 2× cost).
- [ ] `config.js` `loop.maxPasses` is **5** and `PASS_THRESHOLD` in `lib/critic.ts` is **6** (revise until 6/10, at most 5 passes).
- [ ] Anthropic balance topped up (~$40) and auto-reload on; ElevenLabs on a tier that covers the event (see §10).
- [ ] Keys are current (fastest check: Test 2.1 returns a set, no 401).
- [ ] You know the event password.

**Devices to have open (simulate the real room):**
- [ ] **Host laptop** — Chrome. Drives the show.
- [ ] **Projector screen/tab** — a second window for `leaderboard.html`.
- [ ] **2–3 phones** on cellular or a different network (not just the host wifi).

**URLs:**
- Studio (participants): `/`
- Host stage list (you, unlinked): `/stage-list.html`
- Leaderboard (projector): `/leaderboard.html`
- Ballot (audience): reached by scanning the leaderboard QR

---

## 1. Smoke test — is it alive (5 min)

- [ ] **1.1** Open `/`. The password gate appears.
- [ ] **1.2** Enter a **wrong** password → inline "That password is not right", gate stays.
- [ ] **1.3** Enter the correct password → gate closes and does **not** reappear.
- [ ] **1.4** Open `/stage-list.html` → host gate appears; correct password lets you in.
- [ ] **1.5** Open `/leaderboard.html` → a QR code renders and the board loads (empty is fine).

---

## 2. Writing pipeline

- [ ] **2.1** On `/?test=1`, fill the intake (name, deal, topic, take, target, specifics, off-limits) and generate. A set appears, **no 401 / no error**.
- [ ] **2.2** Confirm the **Edge** selector is gone from the intake (only Off-limits remains at the end).
- [ ] **2.3** Content runs **dark by default** — morbid/taboo is allowed unless you named it in Off-limits; nothing gets flagged as a safety violation just for being dark.
- [ ] **2.4** In `?test=1`, the scorecard shows: the six category scores, `laughs X · smirks Y`, the **elevenlabs ≈ N chars → ~M credits/render** line, gate pass/fail, and the **punch-by-punch** list with grades + reasons.
- [ ] **2.5** In `?test=1`, a set scoring under 6 gets a "Punching it up…" revision pass; the loop stops at the first pass scoring 6+ or after pass 5.
- [ ] **2.6** Off-limits works: put a topic in Off-limits, generate, confirm the set avoids it.

---

## 3. Performance: audio, laughs, visualizer, downloads, caching

- [ ] **3.1** Press **Play**. Audio renders and plays in the selected voice.
- [ ] **3.2** **Replay** the same set (press Play again) → it plays **instantly** and the message says "Playing (cached, no new ElevenLabs render)." No new credits spent.
- [ ] **3.3** **Edit the script** (change a word) and press Play → it **re-renders** (cache miss), because the script changed.
- [ ] **3.4 `[laugh]` command:** type `[laugh]` into the set box at two spots, press Play → a 2-second crowd laugh plays **exactly where you typed it**. `[laugh]` is never spoken.
- [ ] **3.5** Auto-laugh fallback: on a set with **no** `[laugh]` markers, a crowd laugh still plays after the critic's LAUGH lines. A set the critic gave 0 LAUGHs plays clean, no crash.
- [ ] **3.6** No spoken markup: the voice never says "pause", "laugh", or a stray tag word.
- [ ] **3.7** The **visualizer face** reacts to the audio; **full screen** fills the screen.
- [ ] **3.8** **Download audio** (`.wav` with laughs, `.mp3` without), **Download video** (`.webm`, Chrome), **Download script** (`.txt`) all save playable/openable files.

---

## 4. Voice preview

- [ ] **4.1** On the intake, **Hear this voice** plays a short sample in the selected voice.
- [ ] **4.2** Preview all six personas — Deadpan, Animated, Charismatic, Angry, **Bubbly Menace**, Theatrical — each plays and sounds distinct.

---

## 5. History

- [ ] **5.1** After a couple of sets, open **History** → listed newest-first with name, voice, score, time.
- [ ] **5.2** **Open** a history entry → loads into Perform and plays.
- [ ] **5.3** **Download** and **Delete** from History both work.

---

## 6. THE SHOW LOOP — publish → stage list → vote (critical)

- [ ] **6.1 Publish.** On `/`, generate a set (optionally add `[laugh]`), then **Send to Stage**. It shows "Rendering audio…" then **"Published to the stage list."** No voting opens here. (If you already Played the set, publishing reuses that render — fast, no extra credits.)
- [ ] **6.2 Appears for host.** On `/stage-list.html`, the set appears at the **top** (newest-first) within a few seconds: name · voice · critic score · time.
- [ ] **6.3 Instant playback.** Press **Play** on the host page → the pre-rendered audio starts **immediately**.
- [ ] **6.4 Vote opens on end.** When the audio **finishes**, the host shows "Voting is open for 2 minutes" and the set's button becomes a **countdown**. Other sets' Play buttons disable during the window.
- [ ] **6.5 QR → ballot.** Scan the leaderboard QR on a phone → the ballot opens for the **currently live** set.
- [ ] **6.6 Cast votes.** From 2–3 phones, submit **Laugh** and **Cringe** (1–5). Each submits without error.
- [ ] **6.6b Written feedback.** Type a note (≤250 chars, live counter) in the feedback box on a phone before hitting Send. On `stage-list.html`, click **Feedback** on that set → the note shows with its `L/C` scores. Multiple phones' notes all appear.
- [ ] **6.7 Live tally.** The leaderboard shows the vote count rising for the active set.
- [ ] **6.8 Auto-close.** At 0s voting closes on its own; the host countdown ends and Play re-enables.
- [ ] **6.9 Re-rank.** The tally freezes and the leaderboard ranks the set (with ≥3 votes it shows a label).
- [ ] **6.10 Next set.** Play a second set → its own fresh 2-minute vote opens; the first set's score stays.
- [ ] **6.11 Data capture.** Open `archive.html` (the "Review past shows" link on the stage list), pick today's date, click **Download this date (JSON)** → the published set carries `brief`, `modelScript`, `publishedScript`, `edited`, the full `card` (categories + punchlines[]), the `tally` (heat + histograms), and `feedback` notes. This lives on the archive page, not the live stage list.

---

## 7. Ranking correctness — HEAT = LAUGH − CRINGE

The ranking is **laugh minus cringe** (equal weight, cringe is a penalty). Verify with three sets:

- [ ] **7.1** Publish and score three sets to roughly these tallies (avg of the phones):
  - Set A: Laugh 50, Cringe 50 → heat **0**
  - Set B: Laugh 25, Cringe 75 → heat **−50**
  - Set C: Laugh 25, Cringe 100 → heat **−75**
- [ ] **7.2** The leaderboard orders them **A (0), B (−50), C (−75)** — the one with **less cringe ranks higher** at equal laughs.
- [ ] **7.3** The `heat` number on the board can be **negative** (e.g. `−50 heat`) — that's expected.
- [ ] **7.4** Heat is re-derived on read: an older set frozen under a prior formula still ranks by the current `LAUGH − CRINGE` after a reload (no re-vote needed).
- [ ] **7.5 (optional)** `npm test` passes locally — the scoring model unit tests match the shipped `stage.ts`.

---

## 8. Concurrency & integrity

- [ ] **8.1 Two publishers.** From two different devices, publish a set each at about the same time. Both appear on the host list, ordered by time.
- [ ] **8.2 Concurrent voters.** During one open window, have all phones vote at once. Every vote lands (count matches the phones).
- [ ] **8.3 One vote per device.** Vote, then change your vote on the same phone before the window closes → count does **not** increase; latest choice replaces the old one.
- [ ] **8.4 Late vote rejected.** After a window closes, try to vote from a phone still on the ballot → rejected / no effect.

---

## 9. Resilience & failure modes

- [ ] **9.1 Wrong host password.** `/stage-list.html` with a wrong password → rejected.
- [ ] **9.2 Audio-not-ready.** If a set's audio upload failed, host Play shows a clear "audio not found" message instead of hanging.
- [ ] **9.3 Reload resilience.** Reload `/stage-list.html` mid-event → the list and any open vote state come back correctly.
- [ ] **9.4 Rate-limit retry.** The write/critique calls retry on 429/529/503 with backoff. You can't easily force this by hand — the proof is §11 (load test) coming back with a high success rate instead of raw "Something went wrong" errors.
- [ ] **9.5 Daily reset.** The board clears at local (Pacific) midnight, so yesterday's sets are gone. To force a clean board mid-day: `POST /api/stage {"a":"reset","e":"tonight","password":"…"}`.

---

## 10. Cost instrumentation (do this on real sets, not placeholders)

- [ ] **10.1** In `?test=1`, read the **elevenlabs ≈ N chars → ~M credits/render** line on 5–10 real sets and average it.
  - On `eleven_turbo_v2_5` the credits number is correct as shown (0.5/char).
  - On `eleven_multilingual_v2`, **double it** (1 credit/char).
- [ ] **10.2** Estimate the event: `avg credits/render × renders-per-person × people`. Confirm your ElevenLabs tier covers it (turbo ~100–150k / multilingual ~200–300k for 100 people → Pro/500k is the safe tier).
- [ ] **10.3** Anthropic: ~$0.06–0.10 per pass; a set takes 1 to 5 passes, so ~$0.06–0.50 per set and ~$20–50 for a 100-person night (rough estimate). Confirm balance + auto-reload before doors.

---

## 11. Load test — 100 writers at once

Simulate the burst before the room does. Ramp up so you don't spend on a full 100-wave until the small ones look good:

```bash
netlify deploy --build            # a preview URL (same account limits, keeps load off the live URL)

BASE=<preview-url> PW=<event-password> USERS=10  node tests/loadtest.mjs
BASE=<preview-url> PW=<event-password> USERS=25  node tests/loadtest.mjs
BASE=<preview-url> PW=<event-password> USERS=50  node tests/loadtest.mjs
BASE=<preview-url> PW=<event-password> USERS=100 node tests/loadtest.mjs
```

- [ ] **11.1** Success rate stays high (ideally 100%) as USERS climbs to 100.
- [ ] **11.2** No wave shows a spike of `429` in the error breakdown. If it does → request an Anthropic rate-limit increase for event day, or lower maxPasses in config.js.
- [ ] **11.3** p95 latency is acceptable for the room (people wait for their set to write).

---

## 12. Dress rehearsal (one full timed run)

Run the whole thing as if it were the show:

1. [ ] Projector: `leaderboard.html` up with QR.
2. [ ] Share the event password. Two "audience" people open `/`, write a set each, hit **Send to Stage**.
3. [ ] Host opens `/stage-list.html`, sees both, **Plays** the first.
4. [ ] Audience scans, hears the set, votes during the 2-minute window.
5. [ ] Score lands on the leaderboard (ranked by LAUGH − CRINGE). Host plays the second. Repeat.
6. [ ] The room could follow it with **no host narration** of the mechanics.

**Pass criteria:** every published set plays instantly, voting opens the instant each set ends, phones can vote, the leaderboard ranks correctly, no console errors, no 401s.

---

## 13. Sign-off

- [ ] All of §6 (show loop) and §7 (ranking) pass.
- [ ] The load test (§11) held at 100 users.
- [ ] The dress rehearsal ran clean end to end.
- [ ] Keys confirmed valid on prod within 24h of the event; balances topped up.
- [ ] Host URL bookmarked on the show laptop: `/stage-list.html`.

Signed off by: ____________________  Date: ____________
