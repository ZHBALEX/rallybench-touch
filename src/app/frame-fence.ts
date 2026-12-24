/** A later WebGPU completion covers all earlier submissions on this queue.
 * If a callback is lost, ask again without adding render work. Never declare
 * the queue empty on the strength of a timer alone. */
export class FrameFence {
  private issued = 0;
  private complete = 0;
  private since = 0;
  private probe = 0;
  private retries = 0;

  get pending() { return this.issued - this.complete; }

  private watch(queue: GPUQueue, id: number) {
    queue.onSubmittedWorkDone().then(() => {
      if (id <= this.complete) return;
      this.complete = id;
      this.retries = 0;
      this.since = this.probe = performance.now();
    }, () => { /* device.lost owns the terminal error */ });
  }
  sent(queue: GPUQueue) {
    if (!this.pending) this.since = this.probe = performance.now();
    this.watch(queue, ++this.issued);
  }
  stalled(queue: GPUQueue, now: number) {
    if (this.pending < 2) return false;
    if (now - this.probe >= 700 && this.retries < 8) {
      this.retries++;
      this.probe = now;
      this.watch(queue, this.issued);
    }
    return now - this.since > 5000;
  }
}
