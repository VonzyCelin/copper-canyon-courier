// flight.js — the Courier's flight model: an honest little energy aeroplane.
// Throttle makes speed, pitch trades speed for height, bank turns, flaps buy
// lift with drag, the gear buys a landing. Stall, fuel and hull all bite.
// Pure state + step(): no DOM, so tests fly it headless.

import { terrainHeight, onStrip, WORLD } from './world.js';

export const PLANE = {
  maxSpeed: 74,        // m/s, about 145 kt flat out
  stallSpeed: 19,      // clean; flaps lower it
  rotateSpeed: 24,
  maxFuel: 100,
};

export function newPlane(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading ?? 0,     // radians, 0 = north (-z), clockwise
    pitch: start.pitch ?? 0,         // climb angle, + up
    bank: 0,                         // + right wing down
    speed: start.speed ?? 0,
    throttle: start.throttle ?? 0,
    fuel: start.fuel ?? PLANE.maxFuel,
    hull: 100,
    gear: start.gear ?? true,
    flaps: 0,                        // 0 up, 1 half, 2 full
    onGround: start.onGround ?? false,
    vy: 0,                           // vertical speed m/s, for the VSI + judge
    crashed: false,
    landed: null,                    // landing report once she stops / settles
    stall: false,
    buffet: 0,                       // 0..1 shake when the wing gives up
    prop: 0,                         // propeller angle, radians
    windX: start.windX ?? 0, windZ: start.windZ ?? 0,
    gustPhase: 0,
  };
}

export function forward(p) {
  return { x: Math.sin(p.heading), z: -Math.cos(p.heading) };
}

export function stallSpeed(p) {
  return PLANE.stallSpeed - p.flaps * 2.6;
}

// One physics step. input: {pitch:-1..1, bank:-1..1, rudder:-1..1,
// throttleDelta, brake:boolean}. Returns events: ['touchdown', report] etc.
export function stepPlane(p, input, dt, t = 0) {
  const events = [];
  if (p.crashed) { p.prop += dt * 2; return events; }
  dt = Math.min(dt, 0.05);

  // --- controls ------------------------------------------------------------
  p.throttle = clamp(p.throttle + (input.throttleDelta ?? 0), 0, 1);
  if (p.fuel <= 0) p.throttle = 0;
  const authority = p.onGround ? clamp(p.speed / PLANE.rotateSpeed, 0, 1) : clamp(p.speed / 30, 0.25, 1);
  p.bank += ((input.bank ?? 0) * 0.95 - p.bank) * Math.min(1, dt * 3.2) * (p.onGround ? 0.25 : 1);
  if (!p.onGround) {
    p.pitch += (input.pitch ?? 0) * dt * 0.85 * authority;
    p.pitch += -p.pitch * dt * 0.22;                 // gentle pitch stability
    p.pitch = clamp(p.pitch, -0.62, 0.55);
  } else {
    // On the roll: pull to rotate once she is fast enough.
    const want = (input.pitch ?? 0) > 0.25 && p.speed > PLANE.rotateSpeed ? 0.16 : 0;
    p.pitch += (want - p.pitch) * Math.min(1, dt * 4);
  }
  p.heading += (p.onGround
    ? (input.rudder ?? 0) * dt * clamp(p.speed / 14, 0, 1) * 0.55
    : Math.tan(p.bank) * 9.81 / Math.max(p.speed, 16) * dt * 0.92
      + (input.rudder ?? 0) * dt * 0.14);
  p.heading = wrapAngle(p.heading);

  // --- energy --------------------------------------------------------------
  const drag = 0.0042 + p.flaps * 0.0021 + (p.gear ? 0.0012 : 0);
  const thrust = p.throttle * 13.5 * (p.fuel > 0 ? 1 : 0);
  let accel = thrust - drag * p.speed * p.speed - Math.sin(p.pitch) * 9.81 * 0.92;
  if (p.onGround) accel -= 1.1 + (input.brake ? 7.5 : 0) + p.speed * 0.012;
  p.speed = clamp(p.speed + accel * dt, 0, PLANE.maxSpeed + 14);
  p.fuel = Math.max(0, p.fuel - dt * (0.22 + p.throttle * 1.05));
  p.prop += dt * (4 + p.throttle * 46 + p.speed * 0.12);

  // --- stall ---------------------------------------------------------------
  p.stall = !p.onGround && p.speed < stallSpeed(p);
  p.buffet += ((p.stall ? 1 : 0) - p.buffet) * Math.min(1, dt * 5);
  if (p.stall) p.pitch -= dt * 0.55;                  // nose drops, as it should

  // --- move ----------------------------------------------------------------
  const f = forward(p);
  const gust = Math.sin(t * 0.7 + p.gustPhase) * 1.6 + Math.sin(t * 1.9) * 0.7;
  const windX = p.windX + gust * 0.4, windZ = p.windZ + gust * 0.25;
  const horiz = p.onGround ? p.speed : p.speed * Math.cos(p.pitch);
  const sink = p.onGround ? 0
    : Math.max(0, stallSpeed(p) - p.speed) * 0.55 + (p.flaps === 0 ? 0.7 : 0.25);
  p.vy = p.onGround ? 0 : Math.sin(p.pitch) * p.speed - sink;
  p.x += (f.x * horiz + windX) * dt;
  p.z += (f.z * horiz + windZ) * dt;
  p.y += p.vy * dt;

  // --- ground --------------------------------------------------------------
  const groundY = terrainHeight(p.x, p.z);
  const gearClear = p.gear ? 1.6 : 0.9;
  if (p.y <= groundY + gearClear) {
    const strip = onStrip(p.x, p.z, 6);
    if (!p.onGround) {
      const report = judgeLanding(p, strip);
      events.push(['touchdown', report]);
      p.hull = Math.max(0, p.hull - report.damage);
      if (report.crashed || p.hull <= 0) {
        p.crashed = true; p.speed = 0; p.y = groundY + 1.1;
        events.push(['crashed', report]);
        return events;
      }
      p.landed = report;
    }
    p.onGround = true;
    p.y = groundY + gearClear;
    p.vy = 0;
    if (p.pitch > 0.2 && p.speed > PLANE.rotateSpeed + 4) p.onGround = false; // bounce off
    if (p.speed < 0.6 && p.throttle < 0.05) p.speed = 0;
  } else if (p.y > groundY + gearClear + 2.5) {
    if (p.onGround && p.speed > PLANE.rotateSpeed - 3) events.push(['liftoff', null]);
    p.onGround = false;
  }

  // Soft world edge: warn, never wall.
  p.outOfBounds = Math.hypot(p.x, p.z) > WORLD.radius;
  return events;
}

// The landing judge: sink rate, speed, bank, gear and surface decide.
export function judgeLanding(p, strip) {
  const sink = -Math.min(0, p.vy);
  let damage = 0;
  const notes = [];
  if (!p.gear) { damage += 34; notes.push('belly landing'); }
  if (sink > 5.5) { damage += (sink - 5.5) * 16; notes.push('dropped her in'); }
  else if (sink > 3.2) { damage += (sink - 3.2) * 6; notes.push('firm arrival'); }
  else if (sink < 1.1 && p.gear) notes.push('greased it');
  if (Math.abs(p.bank) > 0.42) { damage += 26; notes.push('wingtip strike'); }
  if (!strip) { damage += p.speed > 26 ? 42 : 12; notes.push('rough country'); }
  if (p.speed > 52) { damage += 18; notes.push('far too fast'); }
  const crashed = damage >= 78 || sink > 11 || (Math.abs(p.bank) > 0.85 && sink > 2);
  const quality = crashed ? 'crashed'
    : damage === 0 && sink < 1.6 ? 'butter'
    : damage < 10 ? 'good' : damage < 34 ? 'rough' : 'bent';
  return {
    sink: Math.round(sink * 10) / 10,
    speed: Math.round(p.speed),
    onStrip: !!strip, stripName: strip?.name ?? null,
    gear: p.gear, damage: Math.round(damage), crashed, quality, notes,
  };
}

export function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
export function headingDeg(p) {
  return ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
}
export function knots(p) { return p.speed * 1.944; }
export function feet(y) { return y * 3.281; }
