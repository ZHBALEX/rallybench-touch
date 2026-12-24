/** One number for everything that happens before the start: bytes that have arrived and work that is done, with the name of what is still missing. */

/** Name of the part that a file belongs to, for the loading screen. */
const PARTS: [RegExp, string][] = [[/^stage\/(road|tex|litter)/, 'Road'], [/^stage\/(land|props)/, 'Land'], [/^stage\/(scatter)|^veg\//, 'Forest'], [/^stage\/(light|ground)|^sky\//, 'Light'], [/^stage\//, 'Stage'], [/^car\//, 'Car'], [/^rain\//, 'Rain'], [/^audio\//, 'Sound'], [/^grade\//, 'Film']];
export const partOf = (file: string) => PARTS.find(p => p[0].test(file))?.[1] ?? '';

interface Job { name: string; weight: number; /** 0 … 1 */ done: number; running: boolean }

/** Everything that has to be done before the start, with the time that it takes in comparison. It is known from the beginning, so that the figure moves evenly and does not stand at 99 % while the longest work is still to come. */
const PLAN: [string, number][] = [['Stage', .5], ['Light', 5], ['Sound', .5], ['Road', 2.5], ['Land', 1.5], ['Sun', 1.5], ['Car', 1.5], ['Reflections', 1.5], ['Rain', 1.5], ['Water and smoke', 1.5], ['Shaders', 11]];

export class Loading {
  private jobs: Job[] = PLAN.map(([name, weight]) => ({ name, weight, done: 0, running: false })); private bytes = 0; private shown = 0; private file = '';
  /** Milliseconds from the start until each job was finished. */
  readonly times: Record<string, number> = {}; private t0 = performance.now();
  /** note = second line for the time of the download, for example "48 of 190 MB"; wire = do the files come over the network, or were they here already? */
  constructor(private show: (progress: number, step: string, detail: string) => void, private note: () => string = () => '', private wire: () => boolean = () => false) {}

  /** Share of the bytes that have arrived, name of the last file (for Loader.onProgress). */
  arrived = (share: number, file: string) => { this.bytes = share; this.file = file; this.tell(); };

  /** Runs work and counts it. The weight is only used for work that is not in the plan. */
  async run<T>(name: string, weight: number, work: () => Promise<T> | T): Promise<T> {
    let j = this.jobs.find(q => q.name === name); if (!j) this.jobs.push(j = { name, weight, done: 0, running: false }); j.running = true; this.tell(); try { return await work(); } finally { j.done = 1; j.running = false; this.times[name] = Math.round(performance.now() - this.t0); this.tell(); }
  }
  /** The same for a part without which the game can still be played: a failure is written to the console. */
  async tryRun<T>(name: string, weight: number, work: () => Promise<T> | T): Promise<T | null> { try { return await this.run(name, weight, work); } catch (e) { console.warn(`${name}: not there:`, String(e)); return null; } }
  /** How far long work is, 0 … 1. */
  part(name: string, done: number) { const j = this.jobs.find(q => q.name === name); if (j?.running) { j.done = Math.max(j.done, Math.min(.98, done)); this.tell(); } }

  private tell() {
    let all = 0, done = 0, now = ''; for (const j of this.jobs) { all += j.weight; done += j.weight * j.done; if (j.running) now ||= j.name; }
    // over the network the download is the longer part, out of the browser's store it takes a moment; never backwards
    const load = this.wire() ? .66 : .1, work = done / all; this.shown = Math.max(this.shown, Math.min(.995, this.bytes > 0 ? load * this.bytes + (1 - load) * work : work)); this.show(this.shown, this.wire() && this.bytes < 1 && partOf(this.file) || now, this.note());
  }
}

/** Wait until the browser has shown something. */
export const nextFrame = () => new Promise<void>(ok => { let done = false; const go = () => { if (!done) { done = true; ok(); } }; requestAnimationFrame(() => setTimeout(go, 0)); setTimeout(go, 120); });
