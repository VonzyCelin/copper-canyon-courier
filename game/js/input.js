// input.js — keyboard + mouse stick. W/S or arrows pitch, A/D bank, Q/E
// rudder, Shift/Ctrl or wheel throttle, drag for a mouse stick. One-shot
// actions (gear, flaps, camera, drop, pause) queue for the main loop.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.queue = [];
    this.mouseStick = null;
    this.wheelThrottle = 0;
    window.addEventListener('keydown', e => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      const actions = {
        KeyG: 'gear', KeyF: 'flaps', KeyC: 'camera', Space: 'dropOrBrake',
        KeyP: 'pause', KeyR: 'restart', KeyM: 'mute', Escape: 'menu',
        Enter: 'confirm', Digit1: 'mission1', Digit2: 'mission2',
        Digit3: 'mission3', Digit4: 'mission4',
      };
      if (actions[e.code]) this.queue.push(actions[e.code]);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    canvas.addEventListener('pointerdown', e => {
      this.mouseStick = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.mouseStick) return;
      this.mouseStick.dx = (e.clientX - this.mouseStick.x) / 130;
      this.mouseStick.dy = (e.clientY - this.mouseStick.y) / 130;
    });
    const release = () => { this.mouseStick = null; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    window.addEventListener('wheel', e => {
      this.wheelThrottle += -Math.sign(e.deltaY) * 0.07;
    }, { passive: true });
  }
  takeActions() {
    const out = this.queue;
    this.queue = [];
    return out;
  }
  // Continuous flight controls for this frame.
  read(dt) {
    const k = this.keys;
    let pitch = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0)
      - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let bank = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0)
      - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const rudder = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    if (this.mouseStick) {
      bank += clamp(this.mouseStick.dx, -1, 1);
      pitch += clamp(-this.mouseStick.dy, -1, 1);
    }
    let throttleDelta = this.wheelThrottle;
    this.wheelThrottle = 0;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) throttleDelta += dt * 0.55;
    if (k.has('ControlLeft') || k.has('ControlRight')) throttleDelta -= dt * 0.55;
    return {
      pitch: clamp(pitch, -1, 1), bank: clamp(bank, -1, 1), rudder,
      throttleDelta, brake: k.has('Space'),
    };
  }
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
