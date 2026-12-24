/** A real touch release can arrive without a synthesized click. Keep click
 * for keyboard, assistive technology and mouse. Cancel slides off the row. */
export function activate(button: HTMLButtonElement, run: () => void) {
  let finger = -1, x = 0, y = 0, lastTouch = -Infinity;
  button.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    finger = e.pointerId; x = e.clientX; y = e.clientY;
  });
  button.addEventListener('pointercancel', e => { if (finger === e.pointerId) finger = -1; });
  button.addEventListener('pointerup', e => {
    if (finger !== e.pointerId) return;
    finger = -1;
    lastTouch = performance.now();
    const r = button.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom ||
        Math.hypot(e.clientX - x, e.clientY - y) > 18) return;
    run();
  });
  button.addEventListener('click', e => {
    if (e.detail && performance.now() - lastTouch < 750) { e.preventDefault(); return; }
    run();
  });
}
