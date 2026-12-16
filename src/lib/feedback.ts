"use client";

/**
 * Beeps and buzzes for the scan screen. Browsers only allow sound after the
 * user has touched the page once, so call unlockAudio() from a tap handler.
 */
let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // No Web Audio: stay silent.
  }
}

function tone(freq: number, start: number, duration: number, type: OscillatorType = "sine", gain = 0.25) {
  if (!ctx) return;
  const t = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export function feedback(kind: "ok" | "error" | "undo" | "tap") {
  unlockAudio();
  if (kind === "tap") {
    // Wall barcode recognised: short blip, then pick the size.
    tone(1320, 0, 0.07);
    navigator.vibrate?.(40);
  } else if (kind === "ok") {
    tone(1320, 0, 0.12);
    tone(1760, 0.13, 0.16);
    navigator.vibrate?.(120);
  } else if (kind === "undo") {
    tone(880, 0, 0.12);
    tone(660, 0.13, 0.16);
    navigator.vibrate?.([60, 60, 60]);
  } else {
    tone(180, 0, 0.45, "square", 0.18);
    navigator.vibrate?.([250, 100, 250, 100, 250]);
  }
}
