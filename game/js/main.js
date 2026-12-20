// main.js — Copper Canyon Courier's game loop: sortie board, cameras
// (chase / cockpit / tower), ring + star + crate logic, landing verdicts,
// grading, and the screenshot poses. Physics lives in flight.js, paint in
// renderer.js + hud.js; this file conducts.

import { Renderer } from './renderer.js';
import { drawHud } from './hud.js';
import { Input } from './input.js';
import { FlightAudio } from './audio.js';
import { newPlane, stepPlane, forward, clamp } from './flight.js';
import { makeMissions, DROP_ZONES, scoreSortie, currentObjective, fmtTime } from './missions.js';
import { STARS, BALLOONS, balloonPos, terrainHeight } from './world.js';
import { shotFromUrl } from './shots.js';

const glCanvas = document.getElementById('gl');
const hudCanvas = document.getElementById('hud');
const hudCtx = hudCanvas.getContext('2d');
const board = document.getElementById('board');
const pausedEl = document.getElementById('paused');
const renderer = new Renderer(glCanvas);
const input = new Input(glCanvas);
const audio = new FlightAudio();

const state = {
  missions: makeMissions(),
  mission: null,
  plane: null,
  cameraMode: 'chase',
  camera: { x: 0, y: 320, z: 1500, heading: Math.PI, pitch: -0.08, bank: 0 },
  crates: [],
  elapsed: 0,
  time: 0,
  paused: false,
  toast: null, toastUntil: 0,
  result: null,
  title: false,
  finished: false,
  best: {},
  shotPose: null,
};

function resetWorldFlags() {
  for (const z of DROP_ZONES) z.hit = false;
  for (const s of STARS) s.taken = false;
}

function startMission(index, pose = null) {
  resetWorldFlags();
  state.missions = makeMissions();
  state.mission = state.missions[index];
  const start = pose ? { ...state.mission.start, ...pose.plane } : state.mission.start;
  state.plane = newPlane(start);
  if (pose?.plane?.flaps) state.plane.flaps = pose.plane.flaps;
  if (pose && state.mission.kind === 'rings') {
    state.mission.rings.forEach((r, i) => { r.passed = i < pose.ringsPassed; });
  }
  state.crates = [];
  state.elapsed = pose?.elapsed ?? 0;
  state.result = null;
  state.finished = false;
  state.paused = false;
  state.title = !!pose?.title;
  state.cameraMode = pose?.camera ?? 'chase';
  board.hidden = true;
  pausedEl.hidden = true;
  toast(pose ? '' : `${state.mission.icon} ${state.mission.name} — ${state.mission.goal}`);
  audio.ensure(); audio.radio();
  snapCamera();
}

function showBoard() {
  state.mission = null;
  state.result = null;
  state.title = false;
  board.hidden = false;
  buildBoard();
  // Attract mode behind the board: slow orbit over the river bend.
  state.plane = newPlane({ x: 120, y: 330, z: 1050, heading: Math.PI - 0.3, speed: 44, throttle: 0.7, gear: false, bank: -0.3 });
  state.plane.bank = -0.3;
}

function buildBoard() {
  const wrap = document.getElementById('sorties');
  wrap.innerHTML = '';
  makeMissions().forEach((m, i) => {
    const btn = document.createElement('button');
    btn.className = 'sortie';
    const best = state.best[m.id];
    btn.innerHTML = `<div class="name">${m.icon} ${m.name}<span class="key">${i + 1}</span></div>
      <div class="brief">${m.brief}</div>
      ${best ? `<div class="best">Best: ${best.grade} · ${best.score}/1000</div>` : ''}`;
    btn.addEventListener('click', () => startMission(i));
    wrap.appendChild(btn);
  });
}

function toast(msg, seconds = 3.2) {
  state.toast = msg || null;
  state.toastUntil = state.time + seconds;
}

function goalText() {
  const m = state.mission, p = state.plane;
  if (!m) return '';
  if (m.kind === 'rings') {
    const done = m.rings.filter(r => r.passed).length;
    return done >= m.rings.length ? 'Course complete — land anywhere!' : `Ring ${done + 1} of ${m.rings.length}`;
  }
  if (m.kind === 'drops') {
    const hits = DROP_ZONES.filter(z => z.hit).length;
    const left = m.crates - m.dropped;
    return hits >= 3 ? 'All mail delivered — land anywhere!'
      : `${DROP_ZONES.find(z => !z.hit).name} · ${left} crate${left === 1 ? '' : 's'} aboard`;
  }
  if (m.kind === 'landing') {
    return p.onGround && p.speed < 1 ? 'Stopped. Welcome to Mesa Top.'
      : 'Land on Mesa Top strip and stop';
  }
  const stars = STARS.filter(s => s.taken).length;
  return `${stars} of ${STARS.length} golden stars`;
}

function liveScore() {
  if (!state.mission || !state.plane) return 0;
  return scoreSortie(state.mission, state.elapsed, state.plane).score;
}

function finish(crashed) {
  if (state.finished) return;
  state.finished = true;
  const r = scoreSortie(state.mission, state.elapsed, state.plane);
  state.result = { ...r, crashed };
  const prev = state.best[state.mission.id];
  if (!prev || r.score > prev.score) state.best[state.mission.id] = r;
  if (crashed) audio.thud(true); else { audio.chime(); audio.radio(); }
}

function dropCrate() {
  const m = state.mission, p = state.plane;
  if (m?.kind !== 'drops' || p.onGround) return;
  if (m.dropped >= m.crates) { toast('No crates left aboard'); return; }
  m.dropped++;
  const f = forward(p);
  state.crates.push({
    x: p.x, y: p.y - 3, z: p.z,
    vx: f.x * p.speed * 0.82, vz: f.z * p.speed * 0.82, vy: -2, spin: 0,
  });
  toast(`Crate away! ${m.crates - m.dropped} left`);
  audio.blip(520, 0.14, 'triangle', 0.14);
}

function updateCrates(dt) {
  for (const crate of state.crates) {
    crate.spin += dt * 0.7;
    crate.vy = Math.max(crate.vy - dt * 7, -9.5);       // parachute terminal sink
    crate.vx *= (1 - dt * 0.55); crate.vz *= (1 - dt * 0.55);
    crate.x += (crate.vx + (state.plane.windX ?? 0) * 0.6) * dt;
    crate.z += (crate.vz + (state.plane.windZ ?? 0) * 0.6) * dt;
    crate.y += crate.vy * dt;
    const ground = terrainHeight(crate.x, crate.z);
    if (crate.y <= ground + 2) {
      crate.y = ground + 2; crate.landed = true;
      const zone = DROP_ZONES.find(z => !z.hit
        && Math.hypot(crate.x - z.x, crate.z - z.z) < z.r);
      if (zone) {
        zone.hit = true;
        toast(`✉ Delivered to ${zone.name}!`);
        audio.chime();
        if (DROP_ZONES.every(z => z.hit)) setTimeout(() => finish(false), 1400);
      } else {
        toast('Crate down in the scrub — no delivery');
        audio.thud(false);
        if (state.mission.dropped >= state.mission.crates
          && state.crates.every(c => c.landed)) {
          setTimeout(() => finish(false), 1400);
        }
      }
    }
  }
  state.crates = state.crates.filter(c => !c.landed || state.time % 1 < 0.99);
}

function checkObjectives() {
  const m = state.mission, p = state.plane;
  if (!m || state.finished) return;
  if (m.kind === 'rings') {
    const ring = m.rings.find(r => !r.passed);
    if (ring && Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z) < ring.r) {
      ring.passed = true;
      const done = m.rings.filter(r => r.passed).length;
      toast(done >= m.rings.length
        ? `🏁 Course complete in ${fmtTime(state.elapsed)}!`
        : `◎ Ring ${done} of ${m.rings.length} — ${fmtTime(state.elapsed)}`);
      audio.chime();
      if (done >= m.rings.length) setTimeout(() => finish(false), 1600);
    }
  }
  if (m.kind === 'free') {
    for (const star of STARS) {
      if (!star.taken && Math.hypot(p.x - star.x, p.y - star.y, p.z - star.z) < 42) {
        star.taken = true;
        toast(`★ Golden star ${STARS.filter(s => s.taken).length} of ${STARS.length}`);
        audio.star();
        if (STARS.every(s => s.taken)) setTimeout(() => finish(false), 1400);
      }
    }
  }
  // Balloon near-miss: a gentle hull kiss if she truly clips one.
  for (const b of BALLOONS) {
    const pos = balloonPos(b, state.time);
    if (Math.hypot(p.x - pos.x, p.y - pos.y, p.z - pos.z) < b.r * 0.95) {
      p.hull = Math.max(0, p.hull - 6);
      p.speed *= 0.86;
      toast('🎈 Balloon kiss! Hull scuffed');
      audio.thud(false);
      p.x += (p.x - pos.x) * 0.4; p.z += (p.z - pos.z) * 0.4;
    }
  }
}

function handleEvents(events) {
  const p = state.plane, m = state.mission;
  for (const [kind, report] of events) {
    if (kind === 'liftoff') { toast('Airborne! Gear up with G'); audio.radio(); }
    if (kind === 'touchdown') {
      audio.thud(report.damage > 24);
      const where = report.onStrip ? report.stripName : 'the rough';
      toast(report.crashed ? '💥 She\'s down hard'
        : `Touchdown on ${where}: ${report.quality} · sink ${report.sink} m/s${report.notes.length ? ' · ' + report.notes.join(', ') : ''}`, 4.2);
      if (m?.kind === 'landing' && report.onStrip && !report.crashed) {
        // Grade once she rolls to a stop (checked in the loop).
      }
    }
    if (kind === 'crashed') setTimeout(() => finish(true), 1100);
  }
}

function handleActions() {
  const p = state.plane;
  for (const action of input.takeActions()) {
    if (action.startsWith('mission') && !state.mission) {
      startMission(Number(action.slice(7)) - 1);
    } else if (action === 'menu') {
      if (state.mission) showBoard();
    } else if (!state.mission) {
      continue;
    } else if (action === 'gear') {
      p.gear = !p.gear;
      toast(p.gear ? 'Gear down ▼' : 'Gear up ▲', 1.6);
      audio.blip(p.gear ? 340 : 460, 0.12, 'triangle', 0.12);
    } else if (action === 'flaps') {
      p.flaps = (p.flaps + 1) % 3;
      toast(`Flaps ${['up', 'half', 'full'][p.flaps]}`, 1.6);
    } else if (action === 'camera') {
      state.cameraMode = state.cameraMode === 'chase' ? 'cockpit'
        : state.cameraMode === 'cockpit' ? 'tower' : 'chase';
      toast(`${state.cameraMode.toUpperCase()} camera`, 1.4);
      snapCamera();
    } else if (action === 'dropOrBrake') {
      if (!p.onGround) dropCrate();
    } else if (action === 'pause') {
      state.paused = !state.paused;
      pausedEl.hidden = !state.paused;
    } else if (action === 'restart') {
      startMission(state.missions.indexOf(state.mission));
    } else if (action === 'mute') {
      toast(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.4);
    } else if (action === 'confirm' && state.result) {
      startMission(state.missions.indexOf(state.mission));
    }
  }
}

function snapCamera() {
  const p = state.plane;
  if (!p) return;
  const f = forward(p);
  if (state.cameraMode === 'cockpit') {
    state.camera = { x: p.x + f.x * 0.4, y: p.y + 2.7, z: p.z + f.z * 0.4,
      heading: p.heading, pitch: p.pitch, bank: p.bank * 0.85 };
  } else if (state.cameraMode === 'tower') {
    state.camera = { x: p.x + 150, y: p.y + 70, z: p.z + 150,
      heading: Math.atan2(p.x - (p.x + 150), -(p.z - (p.z + 150))), pitch: -0.18, bank: 0 };
  } else {
    state.camera = { x: p.x - f.x * 23, y: p.y + 6.8, z: p.z - f.z * 23,
      heading: p.heading, pitch: p.pitch * 0.55 - 0.1, bank: p.bank * 0.45 };
  }
}

function updateCamera(dt) {
  const p = state.plane, cam = state.camera;
  const f = forward(p);
  const buffetShake = p.buffet * 0.35;
  const shakeX = Math.sin(state.time * 47) * buffetShake;
  const shakeY = Math.cos(state.time * 53) * buffetShake;
  if (state.cameraMode === 'cockpit') {
    cam.x = p.x + f.x * 0.4 + shakeX * 0.2;
    cam.y = p.y + 2.7 + shakeY * 0.2;
    cam.z = p.z + f.z * 0.4;
    cam.heading = p.heading; cam.pitch = p.pitch; cam.bank = p.bank * 0.85;
  } else if (state.cameraMode === 'tower') {
    // Fixed tower near the action, panning to track her.
    cam.heading = Math.atan2(p.x - cam.x, -(p.z - cam.z));
    const dist = Math.hypot(p.x - cam.x, p.z - cam.z);
    cam.pitch = Math.atan2(p.y - cam.y, dist);
    cam.bank = 0;
    if (dist > 900) snapCamera();
  } else {
    const back = 19.5 + p.speed * 0.065, up = 4.0 + p.speed * 0.016;
    const tx = p.x - f.x * back + f.z * -3.6, ty = p.y + up, tz = p.z - f.z * back + f.x * 3.6;
    const k = Math.min(1, dt * 4.2);
    cam.x += (tx - cam.x) * k + shakeX * dt;
    cam.y += (ty - cam.y) * k + shakeY * dt;
    cam.z += (tz - cam.z) * k;
    const ground = terrainHeight(cam.x, cam.z) + 4;
    if (cam.y < ground) cam.y = ground;
    cam.heading += angleDelta(cam.heading, p.heading) * Math.min(1, dt * 5);
    cam.pitch += ((p.pitch * 0.55 - 0.045) - cam.pitch) * Math.min(1, dt * 5);
    cam.bank += (p.bank * 0.45 - cam.bank) * Math.min(1, dt * 5);
  }
}
function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  state.time += dt;
  handleActions();

  if (state.plane && !state.paused) {
    if (state.mission && !state.shotPose) {
      state.elapsed += dt;
      const controls = input.read(dt);
      const events = stepPlane(state.plane, controls, dt, state.time);
      handleEvents(events);
      updateCrates(dt);
      checkObjectives();
      // Dusk Landing grades when she stops on the strip.
      const p = state.plane;
      if (state.mission.kind === 'landing' && p.onGround && p.speed < 0.8
        && p.landed?.onStrip && !state.finished) {
        finish(false);
      }
      if (state.mission.kind === 'free' && p.onGround && p.speed < 0.8
        && state.elapsed > 20 && p.landed && !state.finished
        && STARS.some(s => s.taken)) {
        // Free flight only ends by Esc or crash; landing is a breather.
      }
      audio.update(p);
    } else if (!state.mission) {
      // Attract orbit behind the sortie board.
      const p = state.plane;
      p.heading += dt * 0.055;
      p.bank = -0.3;
      const f = forward(p);
      p.x += f.x * p.speed * dt; p.z += f.z * p.speed * dt;
      p.y = 330 + Math.sin(state.time * 0.24) * 26;
      p.prop += dt * 30;
    } else if (state.shotPose) {
      state.plane.prop += dt * 34;
    }
    updateCamera(dt);
  }
  if (state.toast && state.time > state.toastUntil) state.toast = null;

  const objective = state.mission ? currentObjective(state.mission) : null;
  renderer.draw({
    plane: state.plane, mission: state.mission, camera: state.camera,
    time: state.time, crates: state.crates, dropZones: DROP_ZONES,
  });

  const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
  const w = hudCanvas.clientWidth, h = hudCanvas.clientHeight;
  if (hudCanvas.width !== Math.floor(w * dpr)) {
    hudCanvas.width = Math.floor(w * dpr);
    hudCanvas.height = Math.floor(h * dpr);
  }
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (state.mission) {
    drawHud(hudCtx, w, h, {
      plane: state.plane, mission: state.mission, cameraMode: state.cameraMode,
      elapsed: state.elapsed, goalText: goalText(), liveScore: liveScore(),
      objective, objectiveScreen: objective ? renderer.project(objective, state.camera) : null,
      toast: state.toast, title: state.title, result: state.result, time: state.time,
    });
  } else {
    hudCtx.clearRect(0, 0, w, h);
  }
}

// Boot: a ?shot= pose for screenshots, else the sortie board over the canyon.
const pose = shotFromUrl();
if (pose) {
  state.shotPose = pose;
  startMission(pose.mission, pose);
} else {
  showBoard();
}
window.addEventListener('pointerdown', () => audio.ensure(), { once: true });
requestAnimationFrame(frame);
