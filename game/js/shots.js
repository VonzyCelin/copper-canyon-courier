// shots.js — deterministic screenshot poses: ?shot=cover|cockpit|ring|landing
// Each pose parks the Courier mid-sortie with the HUD lit, so screenshots are
// real renders of the game at its best. No pose, no change: normal play.

import { riverX, STRIPS } from './world.js';

export const SHOTS = {
  // Cover: chase view banking over the river bend, balloons + arch ahead.
  cover: {
    mission: 0, camera: 'chase', title: true, elapsed: 74,
    plane: { x: riverX(980) - 30, y: 305, z: 980, heading: 0.1, pitch: 0.04, bank: -0.38, speed: 49, throttle: 0.78, gear: false, fuel: 82 },
    ringsPassed: 2,
  },
  // Cockpit: steam gauges, yoke, canyon walls either side, ring ahead.
  cockpit: {
    mission: 0, camera: 'cockpit', title: false, elapsed: 118,
    plane: { x: riverX(330), y: 205, z: 330, heading: -0.08, pitch: 0.02, bank: 0.18, speed: 52, throttle: 0.8, gear: false, fuel: 74 },
    ringsPassed: 3,
  },
  // Ring run: threading the arch ring, next ring gold ahead.
  ring: {
    mission: 0, camera: 'chase', title: false, elapsed: 132,
    plane: { x: riverX(-900) + 26, y: 198, z: -610, heading: 0.04, pitch: -0.03, bank: 0.3, speed: 55, throttle: 0.85, gear: false, fuel: 68 },
    ringsPassed: 4,
  },
  // Dusk landing: on final for Mesa Top, gear + flaps out, strip ahead.
  landing: {
    mission: 2, camera: 'chase', title: false, elapsed: 196,
    plane: {
      x: STRIPS[1].x - Math.sin(STRIPS[1].heading) * 430,
      y: STRIPS[1].y + 62, z: STRIPS[1].z + Math.cos(STRIPS[1].heading) * 430,
      heading: STRIPS[1].heading, pitch: -0.07, bank: 0.06, speed: 31,
      throttle: 0.34, gear: true, flaps: 2, fuel: 13,
    },
    ringsPassed: 0,
  },
};

export function shotFromUrl() {
  const name = new URLSearchParams(location.search).get('shot');
  return name && SHOTS[name] ? { name, ...SHOTS[name] } : null;
}
