// Edit this file to set your six voices. Each voiceId is an ElevenLabs Voice Library ID.
// register + settings tune the delivery per persona. label is the comedian-energy reference
// shown in the picker so participants recognize the voice type.
window.OPEN_MIC_CONFIG = {
  // Write → critique → revise until the critic scores 6+ (PASS_THRESHOLD in lib/critic.ts),
  // or until maxPasses is reached. The cap keeps one stubborn set from running up the bill.
  loop: { maxPasses: 5 },
  voices: [
    { key: "deadpan",     name: "The Deadpan Machine",          gender: "F", label: "Tig Notaro energy",     voiceId: "roYauZ4bOLAKvVZTPLre", register: "deadpan, flat, dry",               settings: { stability: 0.85, style: 0.0,  similarity_boost: 0.75 } },
    { key: "warm",        name: "The Animated Storyteller",     gender: "M", label: "Kevin Hart energy",     voiceId: "agL69Vji082CshT65Tcy", register: "animated, energetic",              settings: { stability: 0.32, style: 0.6,  similarity_boost: 0.8 } },
    { key: "charismatic", name: "The Charismatic Truth-Teller", gender: "M", label: "Trevor Noah energy",    voiceId: "qA5SHJ9UjGlW2QwXWR7w", register: "cool, confident, socially sharp",  settings: { stability: 0.4,  style: 0.45, similarity_boost: 0.75 } },
    { key: "angry",       name: "The Angry Ranter",             gender: "F", label: "Ali Wong energy",       voiceId: "D76ZBCtRNVQlqguh1lSg", register: "loud, incredulous",                settings: { stability: 0.28, style: 0.78, similarity_boost: 0.8 } },
    { key: "quirky",      name: "The Bubbly Menace",            gender: "F", label: "Kristen Schaal energy", voiceId: "CyHwTRKhXEYuSd7CbMwI", register: "bubbly, quirky, offbeat, playful", settings: { stability: 0.35, style: 0.65, similarity_boost: 0.75 } },
    { key: "nerd",        name: "The Theatrical Nerd",          gender: "M", label: "Bo Burnham energy",     voiceId: "hYZHGYzFnp1GKImhQtGi", register: "articulate, anxious, theatrical",  settings: { stability: 0.32, style: 0.68, similarity_boost: 0.8 } },
  ],
};
