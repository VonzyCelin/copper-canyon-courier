// missions.js — four sorties over Copper Canyon, each a different kind of
// flying: thread the arches, drop the mail, land her tired at dusk, or just
// wander after golden stars. Scoring grades S–D on time, hull and style.

import { riverX, STRIPS, STARS, terrainHeight } from './world.js';

function ringCourse() {
  // Eight rings: down the river, through two arches, up over the mesa rim.
  const pts = [
    [riverX(1050), 190, 1050], [riverX(650), 165, 650], [riverX(150), 150, 150],
    [riverX(-350), 185, -350], [riverX(-900), 160, -900], [-620, 330, -760],
    [-980, 430, -420], [120, 300, 420],
  ];
  return pts.map(([x, y, z], i) => ({ id: i, x, y, z, r: 34, passed: false }));
}

export const DROP_ZONES = [
  { name: 'Mesa Town well', x: -1120, z: -560, r: 85 },
  { name: 'Riverbend dock', x: 430, z: -1490, r: 85 },
  { name: 'Copper Flats depot', x: 835, z: 965, r: 85 },
].map(z => ({ ...z, y: terrainHeight(z.x, z.z), hit: false }));

export function makeMissions() {
  return [
    {
      id: 'arches', name: 'Arch Runner', icon: '◎',
      brief: 'Thread 8 glowing rings down the canyon, through the stone arches. Beat 2:40 for an S.',
      goal: 'Ring 1 of 8', kind: 'rings',
      start: { x: riverX(1500), y: 300, z: 1500, heading: 0.08, speed: 46, throttle: 0.72, gear: false },
      rings: ringCourse(), par: 160,
    },
    {
      id: 'mail', name: 'Mail for the Mesa', icon: '✉',
      brief: 'Three parachute crates, three towns. Space drops a crate — lead the target, mind the wind.',
      goal: 'Drop crate 1 of 3', kind: 'drops',
      start: { x: 714, y: STRIPS[0].y + 2, z: 1378, heading: -0.32, speed: 0, throttle: 0, gear: true, onGround: true },
      crates: 3, dropped: 0, par: 300,
    },
    {
      id: 'dusk', name: 'Dusk Landing', icon: '☾',
      brief: 'Low fuel, crosswind, one short mesa strip. Gear down, flaps out, aim for the numbers and stop.',
      goal: 'Land on Mesa Top and stop', kind: 'landing',
      start: { x: -350, y: 560, z: 260, heading: -0.75, speed: 44, throttle: 0.4, gear: false, fuel: 16, windX: 7, windZ: -3 },
      par: 240,
    },
    {
      id: 'free', name: 'Golden Hour Wander', icon: '★',
      brief: 'No clock, no cargo. Chase 12 golden stars over the canyon, buzz the balloons, land anywhere.',
      goal: 'Collect golden stars', kind: 'free',
      start: { x: 714, y: STRIPS[0].y + 2, z: 1378, heading: -0.32, speed: 0, throttle: 0, gear: true, onGround: true },
      par: 0,
    },
  ];
}

export function gradeFor(score) {
  return score >= 900 ? 'S' : score >= 760 ? 'A' : score >= 600 ? 'B'
    : score >= 420 ? 'C' : 'D';
}

// Score a finished sortie out of 1000: completion, time vs par, hull kept.
export function scoreSortie(m, elapsed, plane, detail = {}) {
  let score = 0;
  const lines = [];
  if (m.kind === 'rings') {
    const done = m.rings.filter(r => r.passed).length;
    score += done / m.rings.length * 520;
    lines.push(`${done}/${m.rings.length} rings`);
    if (done === m.rings.length) {
      const timePts = Math.max(0, 300 - Math.max(0, elapsed - m.par) * 2.2);
      score += timePts; lines.push(`time ${fmtTime(elapsed)} (par ${fmtTime(m.par)})`);
    }
  } else if (m.kind === 'drops') {
    const hits = DROP_ZONES.filter(z => z.hit).length;
    score += hits / 3 * 620; lines.push(`${hits}/3 crates delivered`);
    score += Math.max(0, 180 - Math.max(0, elapsed - m.par) * 0.5);
    lines.push(`time ${fmtTime(elapsed)}`);
  } else if (m.kind === 'landing') {
    const land = plane.landed;
    if (land?.onStrip && !land.crashed) {
      score += 480; lines.push(`down on ${land.stripName}`);
      score += land.quality === 'butter' ? 300 : land.quality === 'good' ? 230
        : land.quality === 'rough' ? 120 : 40;
      lines.push(`touchdown: ${land.quality}, sink ${land.sink} m/s`);
      score += Math.round(plane.fuel * 4); lines.push(`fuel left ${Math.round(plane.fuel)}%`);
    } else lines.push('never made the strip');
  } else {
    const stars = STARS.filter(s => s.taken).length;
    score += stars / STARS.length * 800; lines.push(`${stars}/${STARS.length} stars`);
    if (plane.landed && !plane.landed.crashed) { score += 120; lines.push('landed safe'); }
  }
  score += plane.hull * 1.8;
  lines.push(`hull ${Math.round(plane.hull)}%`);
  if (plane.crashed) score = Math.min(score, 240);
  score = Math.round(Math.min(1000, score));
  return { score, grade: gradeFor(score), lines, ...detail };
}

export function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Where the objective diamond points right now.
export function currentObjective(m) {
  if (!m) return null;
  if (m.kind === 'rings') {
    const ring = m.rings.find(r => !r.passed);
    return ring ? { ...ring, label: `Ring ${ring.id + 1}` } : null;
  }
  if (m.kind === 'drops') {
    const zone = DROP_ZONES.find(z => !z.hit);
    return zone ? { x: zone.x, y: zone.y + 30, z: zone.z, label: zone.name } : null;
  }
  if (m.kind === 'landing') {
    const s = STRIPS[1];
    return { x: s.x, y: s.y + 12, z: s.z, label: 'Mesa Top strip' };
  }
  const star = STARS.find(s => !s.taken);
  return star ? { ...star, label: 'Golden star' } : null;
}
