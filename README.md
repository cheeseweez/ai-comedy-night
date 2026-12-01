# AI Comedy Night

An open mic where the comedians are written by AI and the audience is not.

Anyone in the room types a few lines about themselves. Claude writes a two-minute stand-up set from it, a second Claude grades the set like a harsh comedy coach, and ElevenLabs performs it in one of six voices. The set goes on a shared stage. The host plays it, the room votes from their phones, and a projected leaderboard ranks the night.

The AI critic scores every set too. Its score is shown next to the room's, never mixed in. The gap between what the machine thought was funny and what the people in the room laughed at is the show.

First run at tiat, San Francisco, 2026. By Shinyoung Park.

## How a night works

1. **Write.** On their phone or laptop, a participant answers a short intake and picks a voice. Claude writes the set; the critic grades it on punchlines, structure, and a safety gate. If it scores under 6/10, the writer revises with the critic's notes and the critic grades it again, up to 5 times.
2. **Send to Stage.** The set is voiced, a laugh track is stitched in at the punchlines, and the finished audio is published to the evening's board.
3. **Play.** The host plays sets from a private list. When a set ends, a two-minute vote opens.
4. **Vote.** The audience scans a QR code and rates each set twice, 1 to 5: did you laugh, and did you cringe.
5. **Rank.** `HEAT = LAUGH - CRINGE`. The leaderboard ranks on HEAT and hands out four awards: Headliner, Critic's pick, Room overruled the machine, and Most cringe.

## Screens

| Page | Who uses it |
|---|---|
| `index.html` | participants: write a set and send it to the stage |
| `stage-list.html` | the host: play sets, open voting (not linked from anywhere, by design) |
| `leaderboard.html` | the projector: ranking, live tally, QR code |
| `vote.html` | the audience: the phone ballot |
| `archive.html` | after the show: past sets, scores, audience notes, JSON export |

## How it's built

A static site plus Netlify Edge Functions. No framework, no build step for the front end.

- **Writing:** `lib/writers-room.ts` (the prompt) and `lib/critic.ts` (the grading rubric), called from `netlify/edge-functions/write.ts` and `critique.ts`. Model: `claude-opus-4-8`.
- **Voice:** `netlify/edge-functions/speak.ts` turns delivery markup like `[pause .4s]` into ElevenLabs speech. The six voices are set in `config.js`.
- **Live room:** `netlify/edge-functions/stage.ts` stores sets, votes and the archive in Netlify Blobs. One vote per device, each vote its own key so simultaneous voters don't overwrite each other.
- **Laugh track:** `laugh.mp3`, a short crowd laugh generated once with ElevenLabs sound effects.

## Run your own

You need a Netlify account, the Netlify CLI (`npm install -g netlify-cli`), an Anthropic API key, and an ElevenLabs API key.

```bash
git clone https://github.com/cheeseweez/ai-comedy-night.git
cd ai-comedy-night
npm install
cp .env.example .env      # then fill in your own keys and an event password
netlify dev --offline     # http://localhost:8888
```

To deploy, set the same four variables in your Netlify site settings (`ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`, `EVENT_PASSWORD`, `ELEVENLABS_MODEL`) and run `netlify deploy --build --prod`.

Put your own ElevenLabs voice IDs in `config.js`. The ones there belong to the original show's account and may not work on yours.

**About the password.** Every endpoint that spends API credits checks `EVENT_PASSWORD` on the server. That password is the only thing standing between the public internet and your API bill. Use a long one, share it only with the room, change it after each event, and remove your keys from Netlify between shows.

The full host manual (run of show, scoring details, archive, feedback data) is in [`docs/HOSTING.md`](docs/HOSTING.md). The pre-show test checklist is in [`TESTING.md`](TESTING.md).

## Tests

```bash
npm test    # the scoring model: HEAT, labels, awards
```

## Cost

The writer revises until the critic gives the set 6/10 or better, up to 5 passes. Each pass is about 6 to 10 cents of Claude, so a set costs roughly 6 to 50 cents, plus ElevenLabs characters for the voice. A night of 20 sets costs a few dollars.
