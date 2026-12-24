/** The audio thread: holds the synthesiser, gets one message per picture, delivers 128 samples at a time. */
import type { Clips } from './clips.ts';
import { Synth } from './synth.ts';
import type { SoundData } from './kit.ts';

// the types of the AudioWorkletGlobalScope are not part of the DOM library
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, processor: unknown): void;
declare const currentTime: number;

/** What the page sends. */
export type ToWorklet =
  | { data: SoundData } | { /** the recordings of crashes: they come later */ clips: Clips }
  /** state of the car for one picture */ | { row: Float32Array; events: Float32Array | null; time: number }
  /** states of a whole drive, played by the clock of the audio thread (tests) */ | { script: { row: Float32Array; events: Float32Array | null; time: number }[] }
  | { beep: number } | { pause: boolean } | { end: true };

class RallySynth extends AudioWorkletProcessor {
  private synth: Synth | null = null; private alive = true; private script: { row: Float32Array; events: Float32Array | null; time: number }[] = []; private next = 0; private paused = false; private one = new Float32Array(128);
  constructor() { super(); this.port.onmessage = e => this.hear(e.data as ToWorklet); }

  private hear(m: ToWorklet) {
    if ('row' in m) this.synth?.post(m.row, m.events ?? [], m.time);
    else if ('data' in m) { try { const s = new Synth(m.data); s.pause(this.paused); this.synth = s; this.port.postMessage({ ready: true }); } catch (e) { this.port.postMessage({ error: String(e) }); } }
    else if ('clips' in m) this.synth?.crash.give(m.clips);
    else if ('beep' in m) this.synth?.beep(m.beep);
    else if ('pause' in m) { this.paused = m.pause; this.synth?.pause(m.pause); }
    else if ('script' in m) { this.script = m.script; this.next = 0; }
    else if ('end' in m) this.alive = false;
  }

  process(_: Float32Array[][], outputs: Float32Array[][]) {
    const s = this.synth, [l, r] = outputs[0]; if (!s || !l) return this.alive; while (this.next < this.script.length && this.script[this.next].time <= currentTime) { const q = this.script[this.next++]; s.post(q.row, q.events ?? [], q.time); }
    s.render(l, r ?? this.one); return this.alive;
  }
}
registerProcessor('rally-synth', RallySynth);
