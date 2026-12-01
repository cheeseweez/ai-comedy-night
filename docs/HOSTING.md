# Open MIC Studio — Phase 1 MVP

A user fills an intake, Claude (Opus 4.8) writes a 2-minute stand-up set, a harsh critic grades it and it rewrites until it scores 6/10 or better (up to 5 passes), and ElevenLabs voices it. Built as a static page plus three Netlify Edge Functions, so the API keys stay server-side.

Two steps for a user:
1. **Write** — answer the intake, pick a voice, generate. Behind the scenes a Writer → Critic → Reviser loop runs up to 5 passes to reach 6/10; the user just sees a short "writing…" state.
2. **Perform** — hear the final set in the chosen voice, download the audio for the show, download the script.

**Set your voices in `config.js`** (no booth): paste your six ElevenLabs voice IDs into the six persona slots.

**Test mode:** add `?test=1` to the URL to watch the critic's plain-text scorecard for every pass. Real users never see it.

## What you need

- The Netlify account you already have.
- The Netlify CLI: `npm install -g netlify-cli`
- An **Anthropic API key** and an **ElevenLabs API key**.

## Environment variables

Set these in the Netlify UI (Site settings → Environment variables), and locally in a gitignored `.env` for `netlify dev`:

| Variable | What it is |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic key (writes the sets). |
| `ELEVENLABS_API_KEY` | Your ElevenLabs key (voices the sets). |
| `EVENT_PASSWORD` | A shared password that gates both endpoints so only attendees spend credits. |
| `ELEVENLABS_MODEL` | Optional. Defaults to `eleven_multilingual_v2`. Set to `eleven_v3` for maximum expressiveness once it is enabled on your account. |

See `.env.example`.

## Run it locally

```bash
cd ai-comedy-night
netlify dev --offline   # serves the page + edge functions at http://localhost:8888
```

**Use `--offline`.** Netlify marks the API keys as *secret*, and plain `netlify dev` hands
secret env vars to the local edge runtime as a token placeholder instead of the real value,
so writing 401s locally. `--offline` reads your local `.env` directly and just works. Keep
`ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `EVENT_PASSWORD`, and `ELEVENLABS_MODEL` in `.env`
(gitignored). The voting board uses Netlify Blobs, which is happiest on the deployed site, so
test the full stage flow there.

## Deploy

```bash
netlify deploy --build --prod
```

Or connect the folder as a Git repo in the Netlify dashboard and it deploys on push. Set the three environment variables in the dashboard before the first real use.

## Verify end to end

1. Open the site with `?test=1`, enter the event password.
2. **Write:** fill the intake, pick a voice, **Write the set**. Watch the scorecard log each pass and the final set appear. (Confirms the Anthropic key and the critic loop.)
3. **Perform:** press **Play** to hear it, then **Download audio**. (Confirms the ElevenLabs key and the markup path.) Pre-generate each contestant's set this way before the show.
4. Drop `?test=1` to see the clean live experience real users get.

## Live audience scoring

The room votes on every set from their phones, and a projected leaderboard ranks the
night. Four screens:

| Screen | URL | Who opens it | What it is |
|---|---|---|---|
| Studio | `index.html` | anyone (share the password) | write a set, then **Send to Stage** to publish it |
| **Stage list** | `stage-list.html` | you, the host | every published set, newest first; **Play** one and voting opens |
| Leaderboard | `leaderboard.html` | the projector | the ranking, the live tally, and the QR the room scans |
| Ballot | `vote.html` | the audience | two taps: **Laugh** and **Cringe**, plus an optional 250-char note for the comic |

**The host page is not linked from any menu, by design.** Open it directly:

> **`https://ai-comedy-night.netlify.app/stage-list.html`**  (local: `http://localhost:8888/stage-list.html`)

### Run of show

1. Put `leaderboard.html` on the projector before doors. It shows the QR, so the room can
   scan whenever they arrive.
2. **Share the event password with the room.** Anyone opens the studio (`index.html`), writes
   a set, and hits **Send to Stage**. That pre-renders the audio (with the laugh track) and
   publishes the set to the shared board. It does **not** start voting.
3. Open **`stage-list.html`** on your host laptop and enter the event password. Every
   published set appears newest-first, with name, voice, critic score, and time.
4. Press **Play** on a set. The pre-rendered audio plays instantly, no live generation, so it
   cannot stall on stage. **When the audio ends, the 2-minute vote opens automatically.**
5. The room votes on their phones. Voting closes on its own clock; the tally freezes and the
   leaderboard re-ranks. Play the next set.

**Daily reset is automatic:** the board clears at local (Pacific) midnight, so each day starts
clean. To wipe it by hand: `POST /api/stage {"a":"reset","e":"tonight","password":"..."}`.

**Running two shows at once?** Add `?e=some-event-id` to all four URLs. Each event id is its
own isolated board.

### Feedback data (for improving the critic later)

Every published set is captured as a labeled example: the brief, the writer's draft vs the
participant's published (edited) script, the full critic scorecard, the audience tally
(heat + histograms), and the written notes. The intended use is a later, human-reviewed pass
that finds where the critic disagreed with the room (on un-edited sets) and proposes a
calibration note for `lib/critic.ts`. The app does not change its own prompts, learning stays
a curate-then-approve step, never automatic.

**Past shows are kept forever, and that's where you download the data.** Every set sent to
stage is written to a durable, date-partitioned archive (`archive/{event}/{date}/{setId}`)
that the nightly clear and the `reset` action never touch. Review and export them from
**`archive.html`** (linked as "Review past shows" on the stage list, not on the live event
view): pick a date to read each set's script, critic score, audience heat, and written notes,
replay the audio, or click **Download this date (JSON)** to pull that day's corpus. The room's
result is snapshotted into the archive when voting closes, so it survives even a reset.

### How the score works

Every phone rates the set twice, 1 to 5:

- **LAUGH** — did you actually laugh out loud?
- **CRINGE** — did it make you squirm?

Each average is normalised to 0-100, then:

```
HEAT = LAUGH - CRINGE            (range -100 to 100)
```

The leaderboard ranks on HEAT. **Laugh helps and cringe hurts, equally.** A set that is
funny with no cringe tops out at 100; a set that only made the room squirm bottoms out at
-100. Cringe is a penalty, not a badge: between two equally funny sets, the one that made
the room squirm *less* ranks higher. The labels below still describe the room's reaction,
but they no longer change the ranking, HEAT does.

Each set also gets a label, which has to be earned:

| Label | Condition |
|---|---|
| `UNHINGED` | laugh >= 60 and cringe >= 50 |
| `CLEAN KILL` | laugh >= 60, low cringe |
| `OOF` | cringe >= 50, laugh under 60 |
| `MIXED ROOM` | laugh 40-59 |
| `POLITE SILENCE` | everything below |
| `DIVISIVE` | extra flag when the laugh votes split (stdev >= 1.3) |

A set needs **3 votes** to be ranked at all; below that it shows as "awaiting votes" so
one enthusiast cannot crown a set.

### The room versus the machine

The AI critic's score is **not blended into HEAT**. It sits next to it, scaled to 0-100,
with the gap shown as `+53` or `-45`. That disagreement is the show: the critic can hand a
set 90 while the room gives it 45. Four awards fall out of it automatically:

- **Headliner** — top HEAT
- **Critic's pick** — top critic score
- **Room overruled the machine** — the room beat the critic by 20 or more
- **Most cringe** — exactly what it says

### Voting integrity

One vote per device, enforced by a random id in the phone's `localStorage`. Changing your
vote before the window closes replaces it rather than stacking. Votes are only accepted
for the set that is currently open. This is a gallery, not an election: clearing your
browser storage gets you a new ballot, which is the right trade for not making anyone log in.

Each vote is written as its own blob key, so simultaneous voters never overwrite each
other. Verified at 20 concurrent votes with zero loss; a tally is a single `list()` call.

### Testing the scoring

```bash
npm test        # runs tests/scoring.test.mjs against the real edge-function code
```

## Notes

- **Voices live in `config.js`.** Paste your six ElevenLabs Voice Library IDs into the persona slots. Audition on the Eleven v3 model for the most natural result.
- **The writing method** is `lib/writers-room.ts`; **the critic** (grading, weights, gates, the "funny without thinking" rule) is `lib/critic.ts`. Both derive from a longer comedy-method doc kept outside this repo. Edit those to tune the comedy or the bar.
- **The loop** runs in `app.js`: write → critique → revise, up to `maxPasses` (set in `config.js`), until overall ≥ 6 (`PASS_THRESHOLD` in `lib/critic.ts`) with the safety gate passing, or it returns the best pass.
- **Delivery markup** (`[pause .4s]`, `*emphasis*`) is converted for the voice model in `netlify/edge-functions/speak.ts`. Tags like `[dry]` pass through for Eleven v3.
- **Cost** is pennies per set. Each pass adds one Claude write plus one critique, so a 3-pass set is still under about 20 cents.

## Files

```
config.js                          your six voice IDs + loop settings  ← edit this
index.html                         two-step page
styles.css                         stage look
app.js                             intake, the loop, downloads, test scorecard
lib/writers-room.ts                the Writers' Room prompt (write + revise)
lib/critic.ts                      the harsh critic + scoring + gates
netlify/edge-functions/write.ts    Claude, streaming (first draft + revisions)
netlify/edge-functions/critique.ts Claude critic, JSON scorecard
netlify/edge-functions/speak.ts    ElevenLabs TTS + markup conversion
netlify/edge-functions/stage.ts    live room: publish set + audio, open voting, tally, leaderboard
netlify/edge-functions/auth.ts     validates the event password at the gate
laugh.mp3                          the crowd-laugh clip (generated once with ElevenLabs)
stage-list.html, stage-list.js     the host's private set list: play a published set, open voting
vote.html, vote.js                 the audience's phone ballot (Laugh / Cringe)
leaderboard.html, leaderboard.js   the projected ranking + QR code
stage.css                          styles for the live-room screens
vendor/qrcode.js                   vendored QR generator (MIT), so nothing loads from a CDN
tests/scoring.test.mjs             the scoring model, run with `npm test`
package.json                       exists only so the bundler can resolve @netlify/blobs
netlify.toml, .env.example         config + env var template
```
