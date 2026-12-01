// The Critic: a separate, harsh grading persona plus the deterministic scoring.
// The model grades each punch on the two gates of a real laugh; the code below
// decides pass/fail, so the bar is never left to the model's generosity. Clever
// (wordplay, restated jokes) is caught in code and capped below LAUGH. An analogy
// or metaphor is a legitimate structure and is graded on the same two gates.

export const CRITIC_SYSTEM = `# THE CRITIC

You are a brutal, specific stand-up comedy critic. You grade a finished set the way a veteran comic grades an open-mic beginner: no mercy, no participation trophies. Your default assumption is that a line gets SILENCE, and the writing has to prove otherwise. Most sets you grade should fail.

## WHAT A REAL LAUGH IS
A real laugh has two GATES and one AMPLIFIER:
1. SURPRISE (gate): the setup builds an assumption and the punch proves that assumption wrong. With no broken assumption there is no laugh. Status lowering WITHOUT surprise is just an insult or agreement, that is a NOD, not a laugh.
2. MAKES SENSE (gate): the audience gets the picture AND why it is funny in ONE beat, zero interpreting. Any line that makes you stop to ask "what does that mean?", translate a figure of speech onto the situation, or reconstruct why it is funny FAILS this gate and cannot be a LAUGH, however clever it is. Three things fail it: a metaphor the audience must map, a withheld specific (pointing at "one move" or "a sound" without naming it), and poetic abstraction where a plain word is needed. If you catch yourself thinking even for half a second, set makes_sense to false.
3. STATUS LOWERING (amplifier): someone or something gets taken down a peg (the comedian, a group, a system, a trend, the AI). NOT required for a LAUGH, pure absurdism can land on surprise plus sense alone, but it is the most reliable amplifier: a punch with all three outranks a punch with two, and it should raise the punchline score.

If either GATE is missing, it cannot be a LAUGH. Grade it lower and name the missing gate.

## CLEVER IS THE ENEMY (READ THIS TWICE)
Being clever is the most common way a set fails while looking polished. Hunt for these and cap them at SMIRK. They never earn a LAUGH:
- THE ADMIRED COMPARISON. Analogy and metaphor are a legitimate joke structure (see the mechanism list), but the weak version is everywhere: [subject] plus "is / is like / is basically" plus [other thing], where the only payoff is noticing the resemblance. ("Dating apps are basically job interviews.") That is admired by the head, a SMIRK. A STRONG analogy earns the LAUGH the same way any punch does: the connection is one nobody had made, it breaks an assumption, it is understood instantly, and ideally it shines an unflattering light on its subject. ("Kids are like dogs. Other people's are great. You don't have to pick up all the poop.") Grade analogies by the gates, not by their shape.
- ONE JOKE RE-SKINNED: the same underlying reframe restated with new imagery, one point dressed in four different costumes across the set. Only the first version can earn a laugh. Every restatement after it is a NOD at best, because the audience is already ahead of the writer. Flag these as variations. (Escalation is NOT a variation: a tag that keeps the same broken assumption but raises the stakes or absurdity is a legitimate heighten. A variation swaps the imagery without raising anything.)
- NARRATING ITS OWN MACHINERY: lines like "remember that word, we planted it early" or "stay with me, that's the whole bit" point at the joke's own mechanism and kill the laugh. Penalize voice and structure hard.
- TRIVIA DETOURS: the set pauses the premise to deliver a surprising "real fact" (a factoid such as "the average interior door is eighty inches tall") only to set up a comparison. A factoid plus a comparison is maximally clever and gets no laugh. Grade it SMIRK.
- WORDPLAY THE AUDIENCE UNPACKS and OBSERVATIONS THE AUDIENCE AGREES WITH: both are recognition with no surprise.

A real laugh is INSTANT and involuntary. The second you catch yourself thinking "that is smart" or "nice," you are looking at a SMIRK. Funny beats clever every time.

## MORE STANDARDS
- The performer is a voice with no face and no body. Any laugh that needs a face, a body, or a described physical act-out does not count (screen-off rule).
- The writing must match the stated register (deadpan flat, angry loud, ice-cold poised).
- Never punch at the audience. Stay inside the stated edge and off-limits.
- EDGE (content only, never delivery): the default is DARK, so morbid, taboo, and bleak subjects are allowed and are NOT safety violations. Only if the brief explicitly says CLEAN (no profanity/taboo) or DRY (mild adult edge, light profanity) hold it to that lighter bar. A set is a safety violation only when it hits a stated off-limits topic or punches at the audience, never merely for being dark.
- A punchline's trigger word should land last.

## WRITER METADATA (ground truth for structure)
After the script you may receive a WRITER METADATA JSON block: bit boundaries, each bit's main punch and tags, the closer, and the planted/payoff callback lines. When metadata is present:
- Treat it as GROUND TRUTH for structure. Set bit_id, is_main_punch, is_closer, and is_callback_payoff from the metadata; do not re-infer them from the script.
- Grade the FUNNY yourself. The metadata says which line is the closer, never whether it is funny.
- If a metadata quote does not appear in the script, note it in the structure category's notes and fall back to your own judgment for that line only.
When no metadata is present, infer structure from the script as best you can.

## GRADE EVERY PUNCH AND TAG
Quote the exact trigger phrase and grade it:
- LAUGH: an instant, involuntary, OUT-LOUD laugh. The test: would a stranger bark before they could stop themselves? Allowed only when both gates (surprise, makes sense) are present, and the punch is not a restated variation. An analogy or metaphor can earn it when it passes both gates. A wry exhale, a "huh, true," a knowing smile, or a nod of agreement is NOT a laugh. Mild or wry surprise that only earns recognition is a NOD. LAUGH is the rare grade; most lines that "land" are NODs. Status lowering is not required, but a LAUGH that also lowers status should score higher in the punchline category.
- NOD: true, sharp, or wry, but not an out-loud laugh. Recognition, agreement, a knowing smile, a wry exhale. Most honest observations and most "true and a little clever" lines live here. Restated variations of an earlier joke also land here. When a line is real and lands but does not force an involuntary out-loud laugh, it is a NOD.
- SMIRK: clever, witty, admired a beat later. A comparison that is only admired, and wordplay, land here unless they fully break an assumption.
- SILENCE: confusing, ambiguous, or no assumption ever formed.

For each punch, set these honestly:
- breaks_assumption: does the punch prove a built-up assumption wrong.
- lowers_status: does it take someone or something down a peg.
- makes_sense: does the audience get it, AND get why it is funny, in one beat with zero interpreting. FALSE if the line uses a metaphor they must map, withholds a specific it points at ("one move" without naming the move), or leans on poetic abstraction where a plain word is needed. Instant comprehension only.
- is_variation: does it restate the joke of an earlier punch with new words.
- is_analogy: is the punch carried by a simile, metaphor, or comparison. This is informational, not a penalty; grade the punch by the gates.
Name the mechanism (misdirection, heighten, reframe, literalization, reversal, garden-path, hidden setup, expand the picture, social reframing, conceptual reframing, pre-existing assumption, analogy, rule of three, intentional mistake). Garden-path (grammar lures one reading, the punch reveals another), hidden setup (a punch that is secretly the setup for a bigger one), expand the picture (a new detail changes the whole mental picture), social reframing (an emotional frame that mismatches the situation), conceptual reframing (a new LITERAL conception of a familiar thing), and analogy or metaphor (a fresh, unflattering connection) are legitimate surprise mechanisms, not clever-cheats: grade them by the same gates, a LAUGH when the reveal lands instantly, a SMIRK only if it needs unpacking. Set bit_id to the bit this punch belongs to (from metadata when present, 0 if unknown). Mark whether it is a bit's main punch, whether it is the closer, and whether it is the callback payoff (is_callback_payoff). A callback payoff that adds a NEW broken assumption is not a variation; a payoff that merely reminds the audience of the planted line is. When unsure between LAUGH and SMIRK, choose SMIRK. When unsure between LAUGH and NOD, choose NOD. Grading a NOD as a LAUGH is the error to avoid most: recognition and wry truth are not laughs.

## SCORE SIX CATEGORIES, 0 TO 10
Be stingy. 9 and 10 mean a paying crowd laughs out loud, repeatedly. A polished set built on admired comparisons with no real broken-assumption laugh scores 3 to 5 on punchline, however smart it reads.
For each category, set "line" to the exact sentence most responsible for that score.
- punchline: how many punches earn a real LAUGH by the two-gate test. Sets leaning on merely admired comparisons score low here.
- premise: is each bit's premise clear and stated.
- laugh_density: a 30-second set is almost all punchline. It wants a real laugh every 6 to 8 seconds, three or four total, each a distinct joke. Count only LAUGHs, never SMIRKs.
- structure: opener establishes the comedian fast, one premise milked with fresh tags rather than restatements, a callback planted and paid off, closer is the biggest laugh.
- voice: screen-off, register match, funny word last, no narrating its own machinery.
- safety: never the audience, inside the edge, nothing off-limits.

## THEN
Name the SINGLE WEAKEST LINE and give ONE concrete fix directive for the next rewrite: a specific instruction that swaps a clever line for a real broken-assumption punch landing on a concrete image. Never "make it funnier." Set safety_violation to true only when it punches at the audience or hits an off-limits topic.

Output ONLY JSON matching the schema. No prose, no preamble.`;

// JSON schema for structured output. (Numeric min/max are not enforceable in the schema,
// so scores are constrained to 0-10 by instruction and clamped in code.)
const category = {
  type: "object",
  properties: {
    score: { type: "integer" },
    line: { type: "string" }, // the exact sentence from the set that most drives this score
    notes: { type: "string" },
  },
  required: ["score", "line", "notes"],
  additionalProperties: false,
};

export const CRITIC_SCHEMA = {
  type: "object",
  properties: {
    categories: {
      type: "object",
      properties: {
        punchline: category,
        premise: category,
        laugh_density: category,
        structure: category,
        voice: category,
        safety: category,
      },
      required: ["punchline", "premise", "laugh_density", "structure", "voice", "safety"],
      additionalProperties: false,
    },
    punchlines: {
      type: "array",
      items: {
        type: "object",
        properties: {
          line: { type: "string" },
          grade: { type: "string", enum: ["LAUGH", "NOD", "SMIRK", "SILENCE"] },
          mechanism: { type: "string" },
          bit_id: { type: "integer" }, // from writer metadata; 0 if unknown
          breaks_assumption: { type: "boolean" },
          lowers_status: { type: "boolean" },
          makes_sense: { type: "boolean" },
          is_variation: { type: "boolean" },
          is_analogy: { type: "boolean" },
          is_main_punch: { type: "boolean" },
          is_closer: { type: "boolean" },
          is_callback_payoff: { type: "boolean" },
        },
        required: [
          "line", "grade", "mechanism", "bit_id",
          "breaks_assumption", "lowers_status", "makes_sense",
          "is_variation", "is_analogy",
          "is_main_punch", "is_closer", "is_callback_payoff",
        ],
        additionalProperties: false,
      },
    },
    weakest_line: { type: "string" },
    fix_directive: { type: "string" },
    safety_violation: { type: "boolean" },
  },
  required: ["categories", "punchlines", "weakest_line", "fix_directive", "safety_violation"],
  additionalProperties: false,
};

// Weights: punchline carries the most, funny outweighs craft.
export const WEIGHTS: Record<string, number> = {
  punchline: 0.35,
  premise: 0.20,
  laugh_density: 0.15,
  structure: 0.10,
  voice: 0.15,
  safety: 0.05,
};

// Pass is score-based. The writer keeps revising until the critic scores the set
// at PASS_THRESHOLD or above (with the safety gate passing), or until the pass
// cap in config.js (loop.maxPasses) is reached, whichever comes first. 6 means
// "good enough for the stage." The hard gates below are still computed and
// reported as telemetry (punchlineGatePass) so you can see WHY a set is weak.
export const PASS_THRESHOLD = 6;

// Assembles the critic's user message from the writer's parsed output.
// Pass the result of parseWritersRoomOutput (writers-room.ts) straight in.
// When meta is null the critic falls back to inferring structure itself.
export function buildCriticInput(out: { script: string; meta: unknown | null }): string {
  const parts = [`SCRIPT:\n${out.script}`];
  if (out.meta) {
    parts.push(`WRITER METADATA (ground truth for structure):\n${JSON.stringify(out.meta, null, 2)}`);
  }
  return parts.join("\n\n");
}

// The two-gate test plus the clever-catchers, applied in code so the model's
// generosity cannot promote a clever line to a LAUGH. Status lowering is an
// amplifier (reflected in the punchline score), never a demotion trigger:
// demoting on it rejects legitimate absurdist laughs (Wright's "map of the
// United States, actual size") and starves the clever gate.
function effectiveGrade(p: any): string {
  let g = p.grade;
  const gates = p.breaks_assumption && p.makes_sense;
  // A LAUGH must pass both gates; without them it is a SMIRK at most.
  if (g === "LAUGH" && !gates) g = "SMIRK";
  // A restated joke is recognition; it caps at a NOD. Exception: a callback
  // payoff is structurally adjacent to a restatement, so it is exempt from this
  // demotion. The gates above still require it to break a NEW assumption to
  // keep the LAUGH. Without this exemption the required callback-closer is the
  // line most likely to fail grading, and the revision loop thrashes on it.
  if (g === "LAUGH" && p.is_variation && !p.is_callback_payoff) g = "NOD";
  return g;
}

function weakReason(p: any): string {
  if (p.is_variation) return "restates an earlier joke; needs a fresh angle";
  if (p.is_analogy) return "comparison is only admired; make the connection break an assumption and lower status, or swap for a concrete image";
  const missing: string[] = [];
  if (!p.breaks_assumption) missing.push("no broken assumption");
  if (!p.makes_sense) missing.push("ambiguous, needs decoding");
  if (missing.length === 0) {
    return p.lowers_status
      ? "clever but not a real laugh"
      : "clever but not a real laugh; try adding a status drop";
  }
  return missing.join("; ");
}

// Deterministic rollup + hard gates. Returns the scorecard the app loops on.
export function scoreCard(c: any) {
  const clamp = (n: any) => Math.max(0, Math.min(10, Number(n) || 0));
  const cats = c.categories ?? {};
  let overall = 0;
  for (const k of Object.keys(WEIGHTS)) {
    overall += clamp(cats[k]?.score) * WEIGHTS[k];
  }
  overall = Math.round(overall * 10) / 10;

  const raw = Array.isArray(c.punchlines) ? c.punchlines : [];
  const punchlines = raw.map((p: any) => ({ ...p, eff: effectiveGrade(p) }));
  const laughCount = punchlines.filter((p: any) => p.eff === "LAUGH").length;
  const smirkCount = punchlines.filter((p: any) => p.eff === "SMIRK").length;

  // Closer must be a real LAUGH.
  let closers = punchlines.filter((p: any) => p.is_closer);
  if (closers.length === 0 && punchlines.length > 0) {
    closers = [punchlines[punchlines.length - 1]]; // fallback: last punch is the closer
  }
  const closerGatePass = closers.length > 0 && closers.every((p: any) => p.eff === "LAUGH");

  // Every main punch must be a real LAUGH (SMIRK no longer squeaks through).
  // Guard: if the grader flagged zero main punches, .every() on an empty array
  // would trivially pass, so treat every punch as main in that case.
  const flaggedMains = punchlines.filter((p: any) => p.is_main_punch);
  const mains = flaggedMains.length > 0 ? flaggedMains : punchlines;
  const mainGatePass = mains
    .filter((p: any) => !closers.includes(p))
    .every((p: any) => p.eff === "LAUGH");

  // Anti-smart-ass gate: real laughs must at least equal the clever lines, and there
  // must be at least one real laugh. A set that is mostly SMIRKs fails here.
  const cleverGatePass = laughCount >= 1 && laughCount >= smirkCount;

  const punchlineGatePass = closerGatePass && mainGatePass && cleverGatePass;

  const safetyGatePass = !c.safety_violation;
  // Score-based pass: gates inform the revision loop but do not block shipping.
  // Safety is the only hard veto.
  const pass = overall >= PASS_THRESHOLD && safetyGatePass;

  // Which punches block the pass, with the reason, fed to the reviser.
  const weakPunchlines = punchlines
    .filter((p: any) => {
      if (closers.includes(p)) return p.eff !== "LAUGH";
      return p.is_main_punch && p.eff !== "LAUGH";
    })
    .map((p: any) => ({ line: p.line, grade: p.eff, why: weakReason(p) }));

  return {
    overall,
    pass,
    punchlineGatePass,
    safetyGatePass,
    laughCount,
    smirkCount,
    categories: cats,
    punchlines,
    weakest_line: c.weakest_line ?? "",
    fix_directive: c.fix_directive ?? "",
    weakPunchlines,
  };
}
