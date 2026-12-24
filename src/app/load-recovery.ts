/** A GPU error-scope promise can outlive even the optional module it checks.
 * Keep a real link available if the graphics queue itself stops responding. */
export class LoadRecovery {
  private last = performance.now();
  private marker = '';
  private step = '';
  private panel?: HTMLElement;
  private timer = window.setInterval(() => this.tick(), 1000);
  progress(value: number, step: string) {
    const marker = step + ':' + Math.floor(value * 1000);
    if (marker !== this.marker) {
      this.marker = marker;
      this.step = step;
      this.last = performance.now();
      this.dismiss();
    }
  }
  private tick() {
    if (document.hidden) { this.last = performance.now(); return; }
    const weather = this.step === 'Rain' || this.step === 'Shaders';
    if (this.panel || performance.now() - this.last < (weather ? 13000 : 24000)) return;
    const host = document.querySelector('.ui .load');
    if (!host) return;
    const panel = this.panel = document.createElement('div');
    panel.className = 'load-recovery';
    panel.setAttribute('role', 'status');
    const label = document.createElement('span');
    label.textContent = weather ? 'Graphics setup is taking longer than expected.' : 'Still waiting for the stage.';
    const link = document.createElement('a');
    const target = new URL(location.href);
    const omit = new Set((target.searchParams.get('no') || '').split(',').filter(Boolean));
    if (weather && !omit.has('rain')) {
      omit.add('rain');
      target.searchParams.set('no', [...omit].join(','));
      link.textContent = 'Restart without windscreen effects';
    } else link.textContent = 'Retry loading';
    link.href = target.href;
    panel.append(label, link);
    host.append(panel);
  }
  private dismiss() { this.panel?.remove(); this.panel = undefined; }
  stop() { clearInterval(this.timer); this.dismiss(); }
}
