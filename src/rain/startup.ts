/** Optional windscreen work stays inside the scene's WebGPU validation scope.
 * Image decodes and async pipelines aren't abortable, so every continuation
 * checks the job before touching the device or installing a render hook. */
export class RainStartup {
  timedOut = false;
  private cancelled = false;
  private cleanups: Array<() => void> = [];
  private count = 0;
  private batch: number;
  readonly preview: boolean;
  private progress: (value: number) => void;

  constructor(mobile = false, progress: (value: number) => void = () => {}) {
    this.batch = mobile ? 2 : 8;
    this.preview = mobile;
    this.progress = progress;
  }

  check() {
    if (this.cancelled) throw new Error('Rain initialization stopped');
  }
  step() {
    this.check();
    // Module, 24 pipelines, pane data, three wiper images, geometry.
    this.progress(Math.min(.95, ++this.count / 32));
  }
  onCancel(dispose: () => void) { this.cleanups.push(dispose); }
  cancel() {
    this.cancelled = true;
    for (const dispose of this.cleanups.splice(0)) dispose();
  }
  commit() { this.cleanups.length = 0; }

  /** Limit simultaneous compiler work especially on phones and tablets. */
  async pipelines<T>(jobs: Array<() => Promise<T>>): Promise<T[]> {
    const result: T[] = [];
    for (let i = 0; i < jobs.length; i += this.batch) {
      this.check();
      result.push(...await Promise.all(jobs.slice(i, i + this.batch).map(async make => {
        const value = await make();
        this.step();
        return value;
      })));
    }
    return result;
  }

  async run<T>(job: () => Promise<T>, timeoutMs = 10_000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.timedOut = true;
        reject(new Error('Timed out preparing dynamic glass. Using baked drops.'));
      }, timeoutMs);
    });
    try {
      return await Promise.race([job(), deadline]);
    } catch (e) {
      this.cancel();
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
