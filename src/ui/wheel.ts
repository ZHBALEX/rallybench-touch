import { h } from './dom';
import { channels, isWheel, wheelProfile, readWheel, saveWheel, travel, valid, type Profile } from '../game/wheel';

const steps = [
  'Center the wheel. Press and release each pedal before capturing neutral.',
  'Turn fully left and hold.',
  'Turn fully right and hold.',
  'Center the wheel. Hold the throttle all the way down.',
  'Release the throttle. Hold the brake all the way down.',
  'Release the pedals. Hold the upshift paddle.',
  'Release the other controls. Hold the downshift paddle.',
  'Hold a button for the handbrake.',
  'Check the bars, then center the wheel and release the controls.',
];
const buttons = ['up', 'down', 'hand'] as const;

export function wheelPage(close: () => void) {
  const device = h('select'), message = h('p', 'wheel-message'), prompt = h('h2'), count = h('small');
  device.setAttribute('aria-label', 'Wheel');
  const next = h('button', 'wheel-next'), skip = h('button', '', 'Skip'), restart = h('button', '', 'Start over');
  const forget = h('button', '', 'Forget wheel'), back = h('button', '', 'Back');
  const rows = h('div', 'wheel-bars'), actions = h('div', 'wheel-actions', next, skip, restart, forget);
  const bars = ['Steering', 'Throttle', 'Brake'].map(label => {
    const line = h('i'), text = h('b');
    rows.append(h('div', '', label, h('span', '', line), text));
    return (x: number, center = false) => {
      const pct = Math.round(100 * x);
      line.style.width = Math.abs(pct) / (center ? 2 : 1) + '%';
      line.style.left = (center ? 50 + Math.min(0, pct / 2) : 0) + '%';
      text.textContent = pct + '%';
    };
  });
  const keys = h('p', 'wheel-keys');
  const el = h('section', 'page plate wheel-setup', h('div', 'body',
    h('header', '', h('h1', '', 'Steering wheel'), back), device, count, prompt, rows, keys, message, actions,
    h('small', '', 'Use Manual in Settings for paddle shifts. Center the wheel and release the pedals before driving.')));
  message.setAttribute('role', 'status');
  let step = 0, rest: number[] = [], draft: Partial<Profile> = {}, list = '';
  const pads = () => Array.from(navigator.getGamepads?.() ?? []).filter((g): g is Gamepad => !!g?.connected);
  const selected = () => pads().find(g => g.index === Number(device.value));
  function start() {
    const g = selected(), profile = wheelProfile();
    draft = g ? { id: g.id, axes: g.axes.length, buttons: g.buttons.length } : {};
    show(g && profile && g.id === profile.id && g.axes.length === profile.axes && g.buttons.length === profile.buttons ? -1 : 0);
  }
  function show(i: number) {
    step = i;
    count.textContent = i < 0 ? 'Calibrated' : 'Step ' + (i + 1) + ' / ' + steps.length;
    prompt.textContent = i < 0 ? 'Test the wheel, pedals and buttons.' : steps[i];
    next.textContent = i < 0 ? 'Recalibrate' : i === 8 ? 'Save' : 'Capture';
    skip.hidden = i < 5 || i > 7; restart.hidden = i <= 0; forget.hidden = !wheelProfile();
    message.textContent = device.value ? 'Hold each control while you select Capture or press Enter.' : 'Connect a wheel and press a button. Your browser must expose it as a gamepad.';
    if (i === 8 || i < 0) message.textContent = 'Turn the wheel and press each pedal to check its range.';
  }
  function capture() {
    const g = selected();
    if (!g || g.id !== draft.id || g.axes.length !== draft.axes || g.buttons.length !== draft.buttons) return start();
    const now = channels(g), error = (text: string) => { message.textContent = text; };
    if (step < 0) return show(0);
    if (step === 0) rest = now;
    else if (step <= 4) {
      const t = travel(rest, now, step <= 2 ? g.axes.length : now.length);
      if (!t) return error('No clear movement. Hold the control at the end of its travel.');
      if (step === 1) draft.left = t;
      if (step === 2) {
        if (t.channel !== draft.left!.channel || (t.end - t.rest) * (draft.left!.end - t.rest) >= 0) return error('Use the same steering axis in the opposite direction.');
        draft.right = t;
      }
      if (step >= 3 && t.channel === draft.left!.channel) return error('Center the wheel before capturing a pedal.');
      if (step === 3) draft.gas = t;
      if (step === 4) {
        draft.brake = t;
        if (!valid(draft as Profile)) return error('Release the throttle and press only the brake.');
      }
    } else if (step < 8) {
      const pressed = g.buttons.flatMap((b, i) => b.pressed ? [i] : []);
      if (pressed.length !== 1) return error('Hold one button or select Skip.');
      const candidate = { ...draft, [buttons[step - 5]]: pressed[0] };
      if (!valid(candidate as Profile)) return error('Already assigned. Choose another button or skip.');
      draft = candidate;
    } else {
      const p = draft as Profile;
      if (!valid(p)) return error('Incomplete calibration. Select Start over.');
      const r = readWheel(p, g);
      if (r.gas || r.brake || r.up || r.down || r.hand || Math.abs(r.steer) > .12) return error('Center the wheel and release all controls to save.');
      const saved = saveWheel(p);
      start(); message.textContent = saved ? 'Saved on this device.' : 'Storage unavailable. Active for this visit only.';
      return;
    }
    show(step + 1);
  }
  function update() {
    const all = pads(), signature = JSON.stringify(all.map(g => [g.index, g.id, g.axes.length, g.buttons.length]));
    if (signature !== list) {
      list = signature;
      const preferred = all.find(g => wheelProfile()?.id === g.id) ?? all.find(isWheel) ?? all[0];
      device.replaceChildren(...all.map(g => new Option(g.id, String(g.index))));
      if (preferred) device.value = String(preferred.index);
      else device.append(new Option('Waiting for a wheel…', ''));
      next.disabled = device.disabled = !preferred;
      start();
    }
    const g = all.find(g => g.index === Number(device.value)), p = step < 0 ? wheelProfile() : draft as Profile;
    const r = g && p && valid(p) ? readWheel(p, g) : null;
    bars[0](r?.steer ?? 0, true); bars[1](r?.gas ?? 0); bars[2](r?.brake ?? 0);
    keys.textContent = r ? [r.up && 'Shift up', r.down && 'Shift down', r.hand && 'Handbrake'].filter(Boolean).join('   ·   ') :
      g ? channels(g).slice(0, g.axes.length).map((x, i) => 'A' + (i + 1) + '  ' + x.toFixed(2)).join('    ') : '';
  }
  device.onchange = start; back.onclick = close; next.onclick = capture;
  skip.onclick = () => show(step + 1);
  restart.onclick = () => { start(); show(0); };
  forget.onclick = () => { const saved = saveWheel(null); start(); if (!saved) message.textContent = 'Storage unavailable. Cleared for this visit only.'; };
  return { name: 'wheel', el, open() { update(); next.focus(); }, update, nav() { return true; } };
}
