// Standalone input adapter. No synthetic keys, UA substitution or score hooks.
import type {Input, Action} from './game/input';
import './touch.css';

export {touchMode} from './core/texture-budget';

export function setupTouch(input: Input, phase: () => string, manual: () => boolean) {
  const panel = document.createElement('div');
  panel.id = 'road-pad';
  panel.hidden = true;
  document.documentElement.classList.add('road-touch');
  document.body.append(panel);
  const chinese = navigator.language.startsWith('zh');
  const words = (cn: string, en: string) => chinese ? cn : en;
  const owners = new Map<string, number>();
  const pending = new Set<Action>();
  const lifetime = new AbortController();
  const options = {signal: lifetime.signal};
  let steering = 0;
  const glyphs: Record<string, string> = {
    pause: 'M8 5v14M16 5v14',
    camera: 'M3 8h4l2-3h6l2 3h4v12H3ZM16 14a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
    reset: 'M4 4v6h6M5 10a8 8 0 1 1 1 8',
    throttle: 'M5 15l7-7 7 7',
    brake: 'M5 9l7 7 7-7',
    handbrake: 'M5 5q-6 7 0 14M19 5q6 7 0 14M9 17V7h4a3 3 0 0 1 0 6H9',
    shiftUp: 'M5 12h14M12 5v14',
    shiftDown: 'M5 12h14'
  };
  function button(id: string, title: string, action?: Action) {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.pad = id;
    el.setAttribute('aria-label', title);
    el.title = title;
    if (glyphs[id]) el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + glyphs[id] + '"/></svg>';
    if (['brake','throttle','handbrake'].includes(id)) {
      const label = document.createElement('span');
      label.textContent = title;
      el.append(label);
    }
    panel.append(el);
    if (action) {
      el.onclick = () => { if (!panel.hidden) pending.add(action); };
      return el;
    }
    function move(e: PointerEvent) {
      if (owners.get(id) !== e.pointerId || id !== 'steer') return;
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left - r.width / 2) / ((r.width - r.height) / 2);
      // Linear thumb travel, dead zone around centre. The car handles speed sensitivity.
      steering = Math.sign(x) * Math.min(1, Math.max(0, Math.abs(x) - .055) / .945);
      el.style.setProperty('--travel', (steering * (r.width - r.height) * .5) + 'px');
    }
    el.onpointerdown = e => {
      if (e.button !== 0 || owners.has(id)) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      owners.set(id, e.pointerId);
      el.classList.add('pressed');
      move(e);
    };
    el.onpointermove = move;
    el.onpointerup = el.onpointercancel = el.onlostpointercapture = e => {
      if (owners.get(id) !== e.pointerId) return;
      owners.delete(id);
      el.classList.remove('pressed');
      if (id === 'steer') centre();
    };
    return el;
  }
  const wheel = button('steer', words('左右滑动转向', 'Slide to steer'));
  wheel.innerHTML = '<i></i><b>‹ &nbsp; ›</b>';
  button('throttle', words('油门', 'GAS'));
  button('brake', words('刹车 / 倒车', 'BRAKE / R'));
  button('handbrake', words('手刹', 'HAND'));
  button('pause', words('暂停', 'Pause'), 'pause');
  button('camera', words('视角', 'Camera'), 'camera');
  button('reset', words('回到路面', 'Recover'), 'reset');
  const up = button('shiftUp', words('升挡', 'Shift up'), 'shiftUp');
  const down = button('shiftDown', words('降挡', 'Shift down'), 'shiftDown');
  function centre() {
    steering = 0;
    wheel.style.removeProperty('--travel');
  }
  function clear() {
    pending.clear();
    owners.clear();
    centre();
    for (const e of panel.querySelectorAll('.pressed')) e.classList.remove('pressed');
  }
  panel.oncontextmenu = e => e.preventDefault();
  window.addEventListener('blur', clear, options);
  window.addEventListener('pagehide', clear, options);
  window.addEventListener('resize', clear, options);
  document.addEventListener('visibilitychange', clear, options);
  const poll = input.poll;
  const dispose = input.dispose;
  let previous = '';
  input.poll = function(dt) {
    poll.call(this, dt);
    const state = this.enabled ? phase() : '';
    if (state !== previous) {
      panel.hidden = !['drive','countdown','replay'].includes(state);
      panel.dataset.mode = state;
      up.hidden = down.hidden = !manual();
      if (panel.hidden || state === 'replay' || previous === 'replay') clear();
      previous = state;
    }
    if (panel.hidden) return;
    for (const action of pending) this.actions.add(action);
    pending.clear();
    if (state === 'replay') return;
    const drive = this.drive;
    if (owners.has('steer') && Math.abs(steering) >= Math.abs(drive.steer)) {
      this.analogSteer = true;
      drive.steer = steering;
    }
    if (owners.has('brake')) drive.brake = 1;
    else if (owners.has('throttle')) drive.throttle = 1;
    if (owners.has('handbrake')) drive.handbrake = 1;
    if (this.actions.has('shiftUp')) drive.shiftUp = true;
    if (this.actions.has('shiftDown')) drive.shiftDown = true;
    if (this.actions.has('reset')) drive.reset = true;
  };
  input.dispose = function() {
    lifetime.abort();
    clear();
    panel.remove();
    document.documentElement.classList.remove('road-touch');
    this.poll = poll;
    this.dispose = dispose;
    dispose.call(this);
  };
}
