// flight.test.mjs — headless checks: the Courier takes off, stalls, lands,
// and the canyon's strips are flat where the chart says they are.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newPlane, stepPlane, judgeLanding, stallSpeed } from '../game/js/flight.js';
import { terrainHeight, onStrip, STRIPS, riverX } from '../game/js/world.js';
import { makeMissions, scoreSortie, gradeFor } from '../game/js/missions.js';

const idle = { pitch: 0, bank: 0, rudder: 0, throttleDelta: 0, brake: false };

test('strips are flat and recognised', () => {
  for (const s of STRIPS) {
    assert.ok(Math.abs(terrainHeight(s.x, s.z) - s.y) < 1.5, s.name);
    assert.equal(onStrip(s.x, s.z)?.id, s.id);
  }
});

test('river runs below the mesas', () => {
  assert.ok(terrainHeight(riverX(0), 0) < 20);
  assert.ok(terrainHeight(riverX(0) + 1500, 0) > 180);
});

test('full throttle takeoff roll lifts off', () => {
  const s = STRIPS[0];
  const p = newPlane({ x: 714, y: s.y + 2, z: 1378, heading: Math.PI - s.heading * 0 + (-0.32 + Math.PI), onGround: true, gear: true });
  p.heading = -0.32; // down the Copper Flats strip, as the sortie starts
  p.throttle = 1;
  let lifted = false;
  for (let i = 0; i < 60 * 30 && !lifted; i++) {
    const events = stepPlane(p, { ...idle, pitch: p.speed > 26 ? 1 : 0 }, 1 / 60, i / 60);
    if (events.some(e => e[0] === 'liftoff') || (!p.onGround && p.y > s.y + 12)) lifted = true;
  }
  assert.ok(lifted, `never lifted: speed ${p.speed} y ${p.y}`);
  assert.ok(p.speed > 24);
});

test('slow flight stalls and drops the nose', () => {
  const p = newPlane({ x: 0, y: 600, z: 0, heading: 0, speed: 14, throttle: 0, gear: false });
  const pitchBefore = p.pitch;
  for (let i = 0; i < 90; i++) stepPlane(p, idle, 1 / 60, i / 60);
  assert.ok(p.stall || p.speed < stallSpeed(p) + 6);
  assert.ok(p.pitch < pitchBefore + 0.05);
  assert.ok(p.vy < 0);
});

test('banked flight turns', () => {
  const p = newPlane({ x: 0, y: 600, z: 0, heading: 0, speed: 48, throttle: 0.7, gear: false });
  for (let i = 0; i < 60 * 6; i++) stepPlane(p, { ...idle, bank: 1 }, 1 / 60, i / 60);
  assert.ok(Math.abs(p.heading) > 0.35, `heading ${p.heading}`);
});

test('landing judge rewards butter, punishes belly + drop', () => {
  const good = newPlane({ x: STRIPS[1].x, y: STRIPS[1].y + 2, z: STRIPS[1].z, speed: 30, gear: true });
  good.vy = -0.8;
  const r1 = judgeLanding(good, STRIPS[1]);
  assert.equal(r1.quality, 'butter');
  assert.equal(r1.damage, 0);
  const bad = newPlane({ x: 0, y: 100, z: 0, speed: 55, gear: false });
  bad.vy = -9;
  const r2 = judgeLanding(bad, null);
  assert.ok(r2.damage > 60);
});

test('fuel burns and empty tank kills thrust', () => {
  const p = newPlane({ x: 0, y: 600, z: 0, speed: 40, throttle: 1, fuel: 0.4, gear: false });
  for (let i = 0; i < 60 * 4; i++) stepPlane(p, idle, 1 / 60, i / 60);
  assert.equal(p.fuel, 0);
  assert.equal(p.throttle, 0);
});

test('four sorties, grades span S to D', () => {
  const missions = makeMissions();
  assert.equal(missions.length, 4);
  assert.equal(gradeFor(950), 'S');
  assert.equal(gradeFor(100), 'D');
  const p = newPlane({ x: 0, y: 300, z: 0, speed: 40 });
  const r = scoreSortie(missions[3], 120, p);
  assert.ok(r.score >= 0 && r.score <= 1000);
});
