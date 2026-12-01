"use strict";

// The AI comic's face, shared by the studio's Perform step (app.js) and the host's
// stage list (stage-list.js) so the room sees the same face the writer saw.
// Audio-reactive, exaggerated, emotive. It reads the performance audio and maps it to
// a mood: bright amber = excited, red = intense, violet = neutral, cool blue = calm.
// This stands in for the facial expression the voice-only comedian does not have.
// Usage: const face = createComicFace(canvas); then each animation frame, face.draw(analyser).
window.createComicFace = function createComicFace(canvas) {
  const g = canvas.getContext("2d");
  let freq = null, wave = null;
  const s = { loud: 0, bass: 0, mid: 0, treble: 0, tone: 0, blink: 0, nextBlink: 3 };
  let t0 = performance.now();

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  function band(arr, lo, hi) {
    let sum = 0;
    for (let i = lo; i < hi; i++) sum += arr[i];
    return sum / (Math.max(1, hi - lo) * 255);
  }

  function readAudio(analyser) {
    if (!analyser) return;
    if (!freq || freq.length !== analyser.frequencyBinCount) {
      freq = new Uint8Array(analyser.frequencyBinCount);
      wave = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteFrequencyData(freq);
    analyser.getByteTimeDomainData(wave);
    const n = freq.length;
    const ex = (x) => clamp01(Math.pow(x * 1.8, 1.4)); // exaggerate: quiet stays low, peaks pop
    s.loud = lerp(s.loud, ex(band(freq, 0, n)), 0.35);
    s.bass = lerp(s.bass, ex(band(freq, 0, Math.floor(n * 0.06))), 0.35);
    s.mid = lerp(s.mid, ex(band(freq, Math.floor(n * 0.06), Math.floor(n * 0.25))), 0.3);
    s.treble = lerp(s.treble, ex(band(freq, Math.floor(n * 0.25), Math.floor(n * 0.7))), 0.4);
    const rawBass = band(freq, 0, Math.floor(n * 0.06));
    const rawTreble = band(freq, Math.floor(n * 0.25), Math.floor(n * 0.7));
    s.tone = lerp(s.tone, clamp01(rawTreble * 2) - clamp01(rawBass * 2), 0.2); // -1 heavy .. +1 bright
  }

  function moodHue() {
    if (s.loud < 0.06) return 210;      // calm blue when near-silent
    if (s.tone > 0.12) return 44;       // excited amber
    if (s.tone < -0.12) return 352;     // intense red
    return 292;                         // neutral violet
  }

  function draw(analyser) {
    const now = performance.now();
    const dt = Math.min(0.05, (now - t0) / 1000);
    t0 = now;
    readAudio(analyser);

    const W = canvas.width, H = canvas.height;
    const cx = W / 2, cy = H / 2, unit = Math.min(W, H);
    const idle = 0.5 + 0.5 * Math.sin(now / 900);
    const energy = Math.max(s.loud, 0.04 + idle * 0.03); // breathe so it never looks dead
    const hue = moodHue();

    // Motion-blur trail.
    g.fillStyle = "rgba(6,5,10,0.30)";
    g.fillRect(0, 0, W, H);

    // Radial spectrum aura.
    if (freq) {
      const bins = 96;
      const rBase = unit * (0.16 + energy * 0.10);
      g.save();
      g.translate(cx, cy);
      g.lineWidth = Math.max(1, unit * 0.006);
      g.lineCap = "round";
      for (let i = 0; i < bins; i++) {
        const idx = Math.floor((i / bins) * (freq.length * 0.6));
        const v = Math.pow(freq[idx] / 255, 1.3);
        const len = rBase * (0.15 + v * 1.7);
        const a = (i / bins) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        g.strokeStyle = `hsla(${hue + i * 0.4}, 90%, ${45 + v * 30}%, ${0.22 + v * 0.6})`;
        g.beginPath();
        g.moveTo(ca * rBase, sa * rBase);
        g.lineTo(ca * (rBase + len), sa * (rBase + len));
        g.stroke();
      }
      g.restore();
    }

    // Core orb (the head).
    const orbR = unit * (0.12 + energy * 0.06);
    const grd = g.createRadialGradient(cx, cy, orbR * 0.2, cx, cy, orbR);
    grd.addColorStop(0, `hsla(${hue}, 95%, ${60 + s.loud * 25}%, 0.95)`);
    grd.addColorStop(1, `hsla(${hue}, 90%, 45%, 0.04)`);
    g.fillStyle = grd;
    g.shadowColor = `hsla(${hue}, 95%, 60%, 0.9)`;
    g.shadowBlur = unit * (0.04 + s.loud * 0.10);
    g.beginPath();
    g.arc(cx, cy, orbR, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;

    // Eyes: openness from excitement, occasional blink.
    s.blink = Math.max(0, s.blink - dt * 8);
    if (now / 1000 > s.nextBlink) { s.blink = 1; s.nextBlink = now / 1000 + 2 + Math.random() * 3; }
    const eyeOpen = clamp01(0.3 + s.treble * 1.4) * (1 - s.blink);
    const eyeDX = orbR * 0.5, eyeY = cy - orbR * 0.28;
    const eyeRx = orbR * 0.17, eyeRy = orbR * 0.17 * (0.14 + eyeOpen);
    for (const sx of [-1, 1]) {
      g.fillStyle = "#06050a";
      g.beginPath();
      g.ellipse(cx + sx * eyeDX, eyeY, eyeRx, eyeRy, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = `hsla(${hue}, 100%, 88%, ${0.5 + s.treble})`;
      g.beginPath();
      g.ellipse(cx + sx * eyeDX, eyeY, eyeRx * 0.4, eyeRy * 0.55, 0, 0, Math.PI * 2);
      g.fill();
    }

    // Mouth: the waveform, opening exaggerated by loudness (the "talking").
    const mouthY = cy + orbR * 0.42, mouthW = orbR * 1.1, open = orbR * (0.06 + s.loud * 0.95);
    g.strokeStyle = `hsla(${hue}, 100%, 82%, 0.95)`;
    g.lineWidth = Math.max(1.5, unit * 0.007);
    g.lineCap = "round";
    g.beginPath();
    const seg = 56;
    for (let i = 0; i <= seg; i++) {
      const p = i / seg;
      const wv = wave ? (wave[Math.floor(p * wave.length)] - 128) / 128 : 0;
      const x = cx - mouthW + p * mouthW * 2;
      const y = mouthY + wv * open;
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
  }

  return { draw };
};
