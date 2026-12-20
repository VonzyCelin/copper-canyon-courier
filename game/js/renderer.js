// renderer.js — a hand-written WebGL painter for Copper Canyon. No library,
// no assets: every mesa, arch, balloon and rivet of the Courier is coloured
// triangles built here. Static country is baked once; the aeroplane, rings,
// stars and balloons are rebuilt each frame into a small dynamic buffer.

import {
  terrainHeight, terrainColor, riverX, hash2, STRIPS, TOWNS, ARCHES,
  BALLOONS, balloonPos, STARS, WORLD,
} from './world.js';

const VERT = `
attribute vec3 aPos; attribute vec3 aCol;
uniform mat4 uMVP; uniform vec3 uCam;
varying vec3 vCol; varying float vDist; varying float vY;
void main(){
  vec4 wp = vec4(aPos, 1.0);
  gl_Position = uMVP * wp;
  vCol = aCol; vDist = distance(aPos, uCam); vY = aPos.y;
}`;
const FRAG = `
precision mediump float;
varying vec3 vCol; varying float vDist; varying float vY;
uniform vec3 uFog; uniform float uFogNear; uniform float uFogFar;
void main(){
  float f = smoothstep(uFogNear, uFogFar, vDist);
  vec3 col = mix(vCol, uFog, f * 0.6);
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 1.16);            // golden-hour saturation
  col = (col - 0.5) * 1.05 + 0.5;              // gentle contrast
  gl_FragColor = vec4(col, 1.0);
}`;

// ---- tiny mesh builder -----------------------------------------------------
class Mesh {
  constructor() { this.pos = []; this.col = []; }
  tri(a, b, c, color) {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...color, ...color, ...color);
  }
  triC(a, b, c, ca, cb, cc) {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...ca, ...cb, ...cc);
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // Axis-aligned or yaw-rotated box, each face shaded like low sun hits it.
  box(cx, cy, cz, sx, sy, sz, color, yaw = 0) {
    const x = sx / 2, y = sy / 2, z = sz / 2;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (px, py, pz) => [cx + px * cs - pz * sn, cy + py, cz + px * sn + pz * cs];
    const sh = f => [color[0] * f, color[1] * f, color[2] * f];
    this.quad(P(-x, y, -z), P(x, y, -z), P(x, y, z), P(-x, y, z), sh(1.12));       // top
    this.quad(P(-x, -y, z), P(x, -y, z), P(x, y, z), P(-x, y, z), sh(0.72));       // south
    this.quad(P(x, -y, -z), P(-x, -y, -z), P(-x, y, -z), P(x, y, -z), sh(0.95));   // north
    this.quad(P(x, -y, z), P(x, -y, -z), P(x, y, -z), P(x, y, z), sh(0.82));       // east
    this.quad(P(-x, -y, -z), P(-x, -y, z), P(-x, y, z), P(-x, y, -z), sh(1.02));   // west
  }
  // Tapered prism along local z (fuselages, hangar roofs): front/back widths.
  prism(cx, cy, cz, len, w0, w1, h0, h1, color, yaw = 0, pitch = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const P = (px, py, pz) => {
      const y2 = py * cp - pz * sp, z2 = py * sp + pz * cp;
      return [cx + px * cs - z2 * sn, cy + y2, cz + px * sn + z2 * cs];
    };
    const sh = f => [color[0] * f, color[1] * f, color[2] * f];
    const f = -len / 2, b = len / 2;
    this.quad(P(-w0, h0, f), P(w0, h0, f), P(w1, h1, b), P(-w1, h1, b), sh(1.1));
    this.quad(P(w0, -h0, f), P(-w0, -h0, f), P(-w1, -h1, b), P(w1, -h1, b), sh(0.6));
    this.quad(P(w0, h0, f), P(w0, -h0, f), P(w1, -h1, b), P(w1, h1, b), sh(0.85));
    this.quad(P(-w0, -h0, f), P(-w0, h0, f), P(-w1, h1, b), P(-w1, -h1, b), sh(1.0));
    this.quad(P(-w0, h0, f), P(-w0, -h0, f), P(w0, -h0, f), P(w0, h0, f), sh(0.95));
    this.quad(P(w1, h1, b), P(w1, -h1, b), P(-w1, -h1, b), P(-w1, h1, b), sh(0.75));
  }
  cylinder(cx, cy, cz, r, h, color, sides = 10) {
    for (let i = 0; i < sides; i++) {
      const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
      const f = 0.72 + 0.4 * Math.max(0, Math.cos(a0 + 0.8));
      const c = [color[0] * f, color[1] * f, color[2] * f];
      this.quad(
        [cx + Math.sin(a0) * r, cy - h / 2, cz + Math.cos(a0) * r],
        [cx + Math.sin(a1) * r, cy - h / 2, cz + Math.cos(a1) * r],
        [cx + Math.sin(a1) * r, cy + h / 2, cz + Math.cos(a1) * r],
        [cx + Math.sin(a0) * r, cy + h / 2, cz + Math.cos(a0) * r], c);
    }
  }
  cone(cx, cy, cz, r, h, color, sides = 10) {
    for (let i = 0; i < sides; i++) {
      const a0 = i / sides * Math.PI * 2, a1 = (i + 1) / sides * Math.PI * 2;
      const f = 0.7 + 0.45 * Math.max(0, Math.cos(a0 + 0.8));
      this.tri([cx + Math.sin(a0) * r, cy, cz + Math.cos(a0) * r],
        [cx + Math.sin(a1) * r, cy, cz + Math.cos(a1) * r],
        [cx, cy + h, cz], [color[0] * f, color[1] * f, color[2] * f]);
    }
  }
  get count() { return this.pos.length / 3; }
}

// ---- static country --------------------------------------------------------
function buildCountry() {
  const m = new Mesh();
  const STEP = 46, R = 3450;
  for (let x = -R; x < R; x += STEP) {
    for (let z = -R; z < R; z += STEP) {
      const corners = [[x, z], [x + STEP, z], [x + STEP, z + STEP], [x, z + STEP]];
      const hs = corners.map(([cx, cz]) => terrainHeight(cx, cz));
      const slope = Math.max(...hs) - Math.min(...hs);
      // Per-corner colours, interpolated by the GPU: smooth strata, no facets.
      const cols = corners.map(([cx, cz], i) => {
        const col = terrainColor(cx, cz, hs[i], slope / STEP);
        const gx = terrainHeight(cx + 24, cz) - terrainHeight(cx - 24, cz);
        const gz = terrainHeight(cx, cz + 24) - terrainHeight(cx, cz - 24);
        const lit = 1 + Math.max(-0.36, Math.min(0.24, (-gx * 0.62 - gz * 0.71) / 105));
        return [col[0] * lit, col[1] * lit, col[2] * lit];
      });
      const P = i => [corners[i][0], hs[i], corners[i][1]];
      if ((x / STEP + z / STEP) % 2 === 0) {
        m.triC(P(0), P(2), P(1), cols[0], cols[2], cols[1]);
        m.triC(P(0), P(3), P(2), cols[0], cols[3], cols[2]);
      } else {
        m.triC(P(0), P(3), P(1), cols[0], cols[3], cols[1]);
        m.triC(P(1), P(3), P(2), cols[1], cols[3], cols[2]);
      }
    }
  }
  // River: a turquoise ribbon with pale foam edges.
  for (let z = -3400; z < 3400; z += 46) {
    const x0 = riverX(z), x1 = riverX(z + 46);
    m.quad([x0 - 72, WORLD.waterY, z], [x0 + 72, WORLD.waterY, z],
      [x1 + 72, WORLD.waterY, z + 46], [x1 - 72, WORLD.waterY, z + 46], [0.0, 0.52, 0.62]);
    m.quad([x0 - 30, WORLD.waterY + 0.4, z], [x0 + 18, WORLD.waterY + 0.4, z],
      [x1 + 18, WORLD.waterY + 0.4, z + 46], [x1 - 30, WORLD.waterY + 0.4, z + 46], [0.12, 0.92, 0.86]);
  }
  // Airstrips: pale dirt, white threshold bars, centreline dashes, windsock pole.
  for (const s of STRIPS) {
    const cs = Math.cos(s.heading), sn = Math.sin(s.heading);
    const at = (along, across, y = s.y + 0.5) =>
      [s.x + along * sn + across * cs, y, s.z - along * cs + across * sn];
    m.quad(at(-s.length / 2, -s.width / 2), at(-s.length / 2, s.width / 2),
      at(s.length / 2, s.width / 2), at(s.length / 2, -s.width / 2), [0.56, 0.48, 0.42]);
    for (let a = -s.length / 2 + 30; a < s.length / 2 - 20; a += 56) {
      m.quad(at(a, -1.6, s.y + 0.8), at(a, 1.6, s.y + 0.8),
        at(a + 26, 1.6, s.y + 0.8), at(a + 26, -1.6, s.y + 0.8), [0.96, 0.93, 0.86]);
    }
    for (const end of [-1, 1]) for (let i = -2; i <= 2; i++) {
      const a = end * (s.length / 2 - 16);
      m.quad(at(a - 9, i * 8 - 2.4, s.y + 0.8), at(a - 9, i * 8 + 2.4, s.y + 0.8),
        at(a + 9, i * 8 + 2.4, s.y + 0.8), at(a + 9, i * 8 - 2.4, s.y + 0.8), [0.97, 0.95, 0.9]);
    }
    // Hangar, tower, fuel drums, parked crates beside each strip.
    const hx = s.x + (s.width / 2 + 42) * cs, hz = s.z + (s.width / 2 + 42) * sn;
    m.box(hx, s.y + 11, hz, 54, 22, 40, [0.55, 0.34, 0.24], s.heading);
    m.prism(hx, s.y + 26, hz, 42, 29, 29, 7, 7, [0.42, 0.26, 0.2], s.heading + Math.PI / 2);
    const tx = s.x - (s.width / 2 + 34) * cs, tz = s.z - (s.width / 2 + 34) * sn;
    m.box(tx, s.y + 17, tz, 12, 34, 12, [0.9, 0.82, 0.7], s.heading);
    m.box(tx, s.y + 38, tz, 17, 9, 17, [0.16, 0.3, 0.38], s.heading);
    m.cone(tx, s.y + 42, tz, 14, 8, [0.62, 0.28, 0.18], 4);
    for (let i = 0; i < 5; i++) {
      const dx = hx + 34 + i * 7, dz = hz + 16;
      m.cylinder(dx, terrainHeight(dx, dz) + 3, dz, 2.6, 6, i % 2 ? [0.75, 0.3, 0.16] : [0.2, 0.45, 0.55], 8);
    }
  }
  // Towns: adobe cubes, flat roofs, a church tower, water tower, windmill.
  const wallCols = [[0.92, 0.78, 0.6], [0.88, 0.66, 0.48], [0.94, 0.84, 0.68], [0.82, 0.58, 0.42]];
  for (const town of TOWNS) {
    for (let i = 0; i < town.houses; i++) {
      const a = hash2(town.seed, i) * Math.PI * 2;
      const d = 30 + hash2(i, town.seed) * 190;
      const x = town.x + Math.cos(a) * d, z = town.z + Math.sin(a) * d * 0.8;
      const w = 16 + hash2(i * 3, town.seed) * 22, h = 10 + hash2(i * 7, town.seed) * 16;
      const y = terrainHeight(x, z);
      m.box(x, y + h / 2, z, w, h, w * 0.85, wallCols[i % 4], hash2(i, 9) * 0.9);
      m.box(x, y + h + 1.2, z, w + 3, 2.4, w * 0.85 + 3, [0.6, 0.34, 0.22], hash2(i, 9) * 0.9);
      if (i % 5 === 0) m.box(x, y + h * 0.55, z - w * 0.44, w * 0.3, h * 0.4, 1.2, [0.15, 0.24, 0.3]);
    }
    const cy = terrainHeight(town.x, town.z);
    m.box(town.x, cy + 16, town.z, 20, 32, 26, [0.95, 0.88, 0.74]);
    m.box(town.x, cy + 44, town.z - 6, 11, 26, 11, [0.93, 0.84, 0.68]);
    m.cone(town.x, cy + 57, town.z - 6, 10, 14, [0.66, 0.3, 0.18], 4);
    const wx = town.x + 120, wz = town.z + 70, wy = terrainHeight(wx, wz);
    m.cylinder(wx, wy + 34, wz, 15, 20, [0.5, 0.56, 0.6], 12);
    m.cone(wx, wy + 44, wz, 17, 10, [0.62, 0.3, 0.18], 12);
    for (const [lx, lz] of [[-11, -11], [11, -11], [-11, 11], [11, 11]]) {
      m.box(wx + lx, wy + 12, wz + lz, 2.4, 26, 2.4, [0.4, 0.3, 0.22]);
    }
  }
  // Stone arches: two legs and a lintel of banded rock.
  for (const arch of ARCHES) {
    const baseY = terrainHeight(arch.x, arch.z);
    const cs = Math.cos(arch.heading), sn = Math.sin(arch.heading);
    for (const side of [-1, 1]) {
      const lx = arch.x + side * arch.span / 2 * cs, lz = arch.z + side * arch.span / 2 * sn;
      for (let i = 0; i < 4; i++) {
        m.box(lx, baseY + arch.height * (i + 0.5) / 4, lz, 30 - i * 3, arch.height / 4 + 2, 34,
          i % 2 ? [0.72, 0.3, 0.16] : [0.84, 0.42, 0.2], arch.heading);
      }
    }
    for (let i = 0; i < 7; i++) {
      const f = (i - 3) / 3;
      const lx = arch.x + f * arch.span / 2 * cs, lz = arch.z + f * arch.span / 2 * sn;
      const lift = (1 - f * f) * 20;
      m.box(lx, baseY + arch.height + lift, lz, arch.span / 6.4, 24, 36,
        i % 2 ? [0.82, 0.38, 0.18] : [0.7, 0.28, 0.15], arch.heading);
    }
  }
  // Rail bridge + a little freight train crossing the river.
  const bz = -520, bx = riverX(bz);
  for (let i = -4; i <= 4; i++) {
    const x = bx + i * 52;
    m.box(x, 58, bz, 54, 5, 12, [0.36, 0.3, 0.28]);
    if (i % 2 === 0) m.box(x, 28, bz, 7, 56, 9, [0.45, 0.36, 0.3]);
  }
  const trainCols = [[0.16, 0.16, 0.18], [0.72, 0.3, 0.16], [0.2, 0.44, 0.5], [0.8, 0.6, 0.2], [0.55, 0.3, 0.42]];
  for (let i = 0; i < 5; i++) {
    const x = bx - 90 + i * 46;
    m.box(x, 68, bz, 40, 15, 11, trainCols[i]);
    if (i === 0) { m.box(x - 12, 80, bz, 16, 10, 10, [0.2, 0.2, 0.22]); m.cylinder(x + 14, 82, bz, 3.4, 12, [0.12, 0.12, 0.13], 8); }
  }
  // Saguaros, scrub and boulders scattered on the flats.
  for (let i = 0; i < 900; i++) {
    const x = (hash2(i, 101) - 0.5) * 6400, z = (hash2(i, 202) - 0.5) * 6400;
    const h = terrainHeight(x, z);
    if (h < 26 || Math.abs(x - riverX(z)) < 170 || onStripPad(x, z)) continue;
    const kind = hash2(i, 303);
    if (kind < 0.42) { // saguaro with arms
      const s = 7 + hash2(i, 404) * 7;
      m.cylinder(x, h + s / 2, z, 1.7, s, [0.22, 0.48, 0.3], 7);
      m.cylinder(x + 3.4, h + s * 0.62, z, 1.1, s * 0.42, [0.24, 0.5, 0.32], 6);
      m.box(x + 1.8, h + s * 0.45, z, 3.6, 1.8, 1.8, [0.22, 0.48, 0.3]);
    } else if (kind < 0.72) {
      m.cone(x, h, z, 4 + hash2(i, 505) * 5, 3 + hash2(i, 606) * 4, [0.3, 0.44, 0.26], 7);
    } else {
      const s = 3 + hash2(i, 707) * 8;
      m.box(x, h + s / 3, z, s, s * 0.7, s * 0.85, [0.72, 0.48, 0.36], hash2(i, 808) * 3);
    }
  }
  // Pink evening clouds: flat-bottomed clusters drifting high.
  for (let i = 0; i < 26; i++) {
    const x = (hash2(i, 909) - 0.5) * 7000, z = (hash2(i, 111) - 0.5) * 7000;
    const y = 860 + hash2(i, 222) * 300;
    for (let j = 0; j < 5; j++) {
      const s = 130 + hash2(i * 10 + j, 333) * 190;
      m.box(x + (j - 2) * 120, y + hash2(j, i) * 26, z + (hash2(j, 444) - 0.5) * 90,
        s, 30 + hash2(j, 555) * 22, s * 0.55,
        j % 2 ? [1.0, 0.66, 0.6] : [0.95, 0.52, 0.58], hash2(i, j) * 0.6);
    }
  }
  return m;
}
function onStripPad(x, z) {
  return STRIPS.some(s => Math.hypot(x - s.x, z - s.z) < s.length * 0.62);
}

// ---- the Courier -----------------------------------------------------------
function buildPlane(m, p, t) {
  // Local frame: x right, y up, z aft. Rotate bank -> pitch -> heading.
  const cb = Math.cos(p.bank), sb = Math.sin(p.bank);
  const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch);
  const ch = Math.cos(p.heading), sh = Math.sin(p.heading);
  const P = (x, y, z) => {
    let x1 = x * cb + y * sb, y1 = -x * sb + y * cb, z1 = z;
    let y2 = y1 * cp - z1 * sp, z2 = y1 * sp + z1 * cp;
    return [p.x + x1 * ch - z2 * sh, p.y + y2, p.z + x1 * sh + z2 * ch];
  };
  const quad = (a, b, c, d, col) => m.quad(P(...a), P(...b), P(...c), P(...d), col);
  const box = (cx, cy, cz, sx, sy, sz, col) => {
    const x = sx / 2, y = sy / 2, z = sz / 2;
    quad([cx - x, cy + y, cz - z], [cx + x, cy + y, cz - z], [cx + x, cy + y, cz + z], [cx - x, cy + y, cz + z], shade(col, 1.14));
    quad([cx - x, cy - y, cz + z], [cx + x, cy - y, cz + z], [cx + x, cy + y, cz + z], [cx - x, cy + y, cz + z], shade(col, 0.74));
    quad([cx + x, cy - y, cz - z], [cx - x, cy - y, cz - z], [cx - x, cy + y, cz - z], [cx + x, cy + y, cz - z], shade(col, 0.96));
    quad([cx + x, cy - y, cz + z], [cx + x, cy - y, cz - z], [cx + x, cy + y, cz - z], [cx + x, cy + y, cz + z], shade(col, 0.84));
    quad([cx - x, cy - y, cz - z], [cx - x, cy - y, cz + z], [cx - x, cy + y, cz + z], [cx - x, cy + y, cz - z], shade(col, 1.04));
  };
  const cream = [1.0, 0.94, 0.82], copper = [0.9, 0.32, 0.1], teal = [0.03, 0.56, 0.62];
  const glass = [0.1, 0.24, 0.34], dark = [0.16, 0.15, 0.16];
  // Fuselage: three tapered sections, nose to tail.
  const sections = [
    [-5.6, 0.62, 0.78], [-3.4, 0.95, 1.05], [-0.6, 1.02, 1.12],
    [2.2, 0.82, 0.92], [4.6, 0.42, 0.55], [6.2, 0.16, 0.3],
  ];
  for (let i = 0; i < sections.length - 1; i++) {
    const [z0, w0, h0] = sections[i], [z1, w1, h1] = sections[i + 1];
    const col = i === 0 ? copper : cream;
    quad([-w0, h0, z0], [w0, h0, z0], [w1, h1, z1], [-w1, h1, z1], shade(col, 1.13));
    quad([w0, -h0, z0], [-w0, -h0, z0], [-w1, -h1, z1], [w1, -h1, z1], shade(col, 0.62));
    quad([w0, h0, z0], [w0, -h0, z0], [w1, -h1, z1], [w1, h1, z1], shade(col, 0.86));
    quad([-w0, -h0, z0], [-w0, h0, z0], [-w1, h1, z1], [-w1, -h1, z1], shade(col, 1.05));
  }
  // Copper cheatline + cabin windows both sides.
  for (const side of [-1, 1]) {
    quad([side * 1.03, 0.08, -3.2], [side * 1.03, -0.34, -3.2],
      [side * 0.7, -0.2, 3.4], [side * 0.7, 0.16, 3.4], copper);
    for (let i = 0; i < 3; i++) {
      const z = -1.9 + i * 1.35;
      quad([side * 1.04, 0.78, z], [side * 1.04, 0.3, z],
        [side * 1.0, 0.3, z + 0.85], [side * 1.0, 0.78, z + 0.85], glass);
    }
  }
  // Windscreen + high wing with copper tips, flaps and ailerons.
  quad([-0.78, 1.28, -3.1], [0.78, 1.28, -3.1], [0.92, 0.55, -2.2], [-0.92, 0.55, -2.2], glass);
  box(0, 1.42, -0.7, 15.6, 0.34, 2.5, cream);
  box(-7.35, 1.42, -0.7, 1.1, 0.38, 2.5, copper);
  box(7.35, 1.42, -0.7, 1.1, 0.38, 2.5, copper);
  const flapDrop = p.flaps * 0.22;
  box(-3.4, 1.34 - flapDrop, 0.85, 5.4, 0.2, 0.85, teal);
  box(3.4, 1.34 - flapDrop, 0.85, 5.4, 0.2, 0.85, teal);
  // Struts, tailplane, fin with a copper sun disc.
  for (const side of [-1, 1]) {
    quad([side * 0.9, -0.7, -1.4], [side * 1.0, -0.55, -0.9],
      [side * 4.6, 1.3, -0.9], [side * 4.6, 1.3, -1.4], shade(cream, 0.9));
  }
  box(0, 0.42, 5.9, 5.6, 0.24, 1.7, cream);
  box(-2.65, 0.42, 5.9, 0.5, 0.28, 1.7, copper);
  box(2.65, 0.42, 5.9, 0.5, 0.28, 1.7, copper);
  quad([0.14, 0.5, 4.7], [0.14, 0.5, 6.4], [0.14, 2.5, 6.3], [0.14, 2.1, 5.2], teal);
  quad([-0.14, 0.5, 6.4], [-0.14, 0.5, 4.7], [-0.14, 2.1, 5.2], [-0.14, 2.5, 6.3], shade(teal, 1.1));
  for (const side of [-1, 1]) {
    const cx = side * 0.17;
    for (let i = 0; i < 10; i++) {
      const a0 = i / 10 * Math.PI * 2, a1 = (i + 1) / 10 * Math.PI * 2;
      m.tri(P(cx, 1.55, 5.75),
        P(cx, 1.55 + Math.sin(a0) * 0.52, 5.75 + Math.cos(a0) * 0.52),
        P(cx, 1.55 + Math.sin(a1) * 0.52, 5.75 + Math.cos(a1) * 0.52), [0.98, 0.72, 0.3]);
    }
  }
  // Propeller: blurred disc + two blades, spinner.
  const pz = -5.95;
  for (let i = 0; i < 18; i++) {
    const a0 = i / 18 * Math.PI * 2, a1 = (i + 1) / 18 * Math.PI * 2;
    m.tri(P(0, 0, pz), P(Math.cos(a0) * 1.72, Math.sin(a0) * 1.72, pz),
      P(Math.cos(a1) * 1.72, Math.sin(a1) * 1.72, pz), [0.48, 0.42, 0.4]);
  }
  const pa = p.prop;
  box(Math.cos(pa) * 1.0, Math.sin(pa) * 1.0, pz - 0.08, 0.34, 2.0, 0.12, dark);
  box(-Math.cos(pa) * 1.0, -Math.sin(pa) * 1.0, pz - 0.08, 0.34, 2.0, 0.12, dark);
  box(0, 0, pz - 0.25, 0.55, 0.55, 0.7, copper);
  // Fixed gear with wheel spats (retracts into the belly visually).
  if (p.gear) {
    for (const side of [-1, 1]) {
      quad([side * 0.8, -0.8, -2.2], [side * 0.95, -0.8, -1.7],
        [side * 1.75, -2.15, -1.7], [side * 1.75, -2.15, -2.2], shade(cream, 0.85));
      box(side * 1.8, -2.35, -1.95, 0.5, 1.15, 1.5, copper);
      box(side * 1.8, -2.75, -1.95, 0.56, 0.72, 0.72, dark);
    }
    box(0, -1.5, 5.6, 0.3, 0.9, 0.3, dark);
    box(0, -2.0, 5.6, 0.34, 0.5, 0.5, dark);
  }
  // Nav lights: red left, green right, white tail — they read at dusk.
  const blink = (t % 1.1) < 0.12 ? 1.6 : 1;
  box(-7.9, 1.42, -0.7, 0.3, 0.3, 0.3, [1 * blink, 0.16, 0.12]);
  box(7.9, 1.42, -0.7, 0.3, 0.3, 0.3, [0.15, 0.95 * blink, 0.3]);
  return P;
}
function shade(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }

// ---- dynamic props ---------------------------------------------------------
function buildDynamic(scene) {
  const m = new Mesh();
  const { plane, mission, time, crates } = scene;
  // Rings: glowing torus segments, next ring bright gold, rest teal.
  if (mission?.kind === 'rings') {
    const next = mission.rings.find(r => !r.passed);
    for (const ring of mission.rings) {
      if (ring.passed) continue;
      const isNext = ring === next;
      const col = isNext ? [1, 0.76, 0.25] : [0.2, 0.85, 0.8];
      const pulse = isNext ? 1 + Math.sin(time * 4) * 0.05 : 1;
      ringMesh(m, ring.x, ring.y, ring.z, ring.r * pulse, 2.4, col);
      ringMesh(m, ring.x, ring.y, ring.z, ring.r * 0.82 * pulse, 0.9, shade(col, 0.75));
    }
  }
  // Drop zones: big painted target circles on the ground.
  if (mission?.kind === 'drops') {
    for (const zone of scene.dropZones) {
      if (zone.hit) continue;
      for (let i = 0; i < 24; i++) {
        const a0 = i / 24 * Math.PI * 2, a1 = (i + 1) / 24 * Math.PI * 2;
        m.quad(
          [zone.x + Math.cos(a0) * zone.r, zone.y + 1.2, zone.z + Math.sin(a0) * zone.r],
          [zone.x + Math.cos(a1) * zone.r, zone.y + 1.2, zone.z + Math.sin(a1) * zone.r],
          [zone.x + Math.cos(a1) * zone.r * 0.78, zone.y + 1.2, zone.z + Math.sin(a1) * zone.r * 0.78],
          [zone.x + Math.cos(a0) * zone.r * 0.78, zone.y + 1.2, zone.z + Math.sin(a0) * zone.r * 0.78],
          [0.98, 0.5, 0.18]);
      }
      // Light pillar so the target reads from altitude.
      m.cylinder(zone.x, zone.y + 90, zone.z, 3.2, 180, [1, 0.72, 0.3], 8);
    }
  }
  // Golden stars, slowly turning.
  if (mission?.kind === 'free') {
    for (const star of STARS) {
      if (star.taken) continue;
      starMesh(m, star.x, star.y + Math.sin(time * 1.6 + star.id) * 5, star.z, 13, time * 0.9 + star.id);
    }
  }
  // Balloons: striped envelopes, basket, burner glow.
  const balloonCols = [
    [[0.88, 0.3, 0.2], [0.97, 0.9, 0.76]], [[0.14, 0.5, 0.58], [0.98, 0.76, 0.3]],
    [[0.55, 0.3, 0.62], [0.95, 0.62, 0.5]], [[0.2, 0.62, 0.38], [0.97, 0.9, 0.76]],
  ];
  for (const b of BALLOONS) {
    const pos = balloonPos(b, time);
    const [c0, c1] = balloonCols[b.hue];
    const bands = 9, segs = 14;
    for (let band = 0; band < bands; band++) {
      const v0 = band / bands, v1 = (band + 1) / bands;
      const r0 = Math.sin(Math.PI * (0.12 + v0 * 0.8)) * b.r;
      const r1 = Math.sin(Math.PI * (0.12 + v1 * 0.8)) * b.r;
      const y0 = pos.y + (v0 - 0.42) * b.r * 2.1, y1 = pos.y + (v1 - 0.42) * b.r * 2.1;
      for (let i = 0; i < segs; i++) {
        const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
        const col = (i + band) % 2 ? c0 : c1;
        const f = 0.74 + 0.38 * Math.max(0, Math.cos(a0 + 0.8));
        m.quad([pos.x + Math.sin(a0) * r0, y0, pos.z + Math.cos(a0) * r0],
          [pos.x + Math.sin(a1) * r0, y0, pos.z + Math.cos(a1) * r0],
          [pos.x + Math.sin(a1) * r1, y1, pos.z + Math.cos(a1) * r1],
          [pos.x + Math.sin(a0) * r1, y1, pos.z + Math.cos(a0) * r1], shade(col, f));
      }
    }
    m.box(pos.x, pos.y - b.r * 1.28, pos.z, 7, 6, 7, [0.55, 0.38, 0.24]);
    m.cone(pos.x, pos.y - b.r * 1.02, pos.z, 4.5, 7, [1, 0.62, 0.22], 8);
  }
  // Falling crates under parachutes.
  for (const crate of crates) {
    m.box(crate.x, crate.y, crate.z, 3.4, 3.4, 3.4, [0.72, 0.52, 0.32], crate.spin);
    m.cone(crate.x, crate.y + 6.5, crate.z, 7.5, 3.6, [0.94, 0.46, 0.2], 10);
    for (const [ox, oz] of [[-6, -6], [6, -6], [-6, 6], [6, 6]]) {
      m.box(crate.x + ox / 2, crate.y + 4.6, crate.z + oz / 2, 0.3, 5.5, 0.3, [0.3, 0.26, 0.22]);
    }
  }
  buildPlane(m, plane, time);
  return m;
}
function ringMesh(m, cx, cy, cz, r, tube, col) {
  const segs = 30;
  for (let i = 0; i < segs; i++) {
    const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
    const p0 = [cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cz];
    const p1 = [cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cz];
    m.quad([p0[0], p0[1], cz - tube], [p1[0], p1[1], cz - tube],
      [p1[0], p1[1], cz + tube], [p0[0], p0[1], cz + tube], shade(col, 0.9 + 0.25 * Math.sin(a0)));
    m.quad([cx + Math.cos(a0) * (r - tube), cy + Math.sin(a0) * (r - tube), cz],
      [cx + Math.cos(a1) * (r - tube), cy + Math.sin(a1) * (r - tube), cz],
      [cx + Math.cos(a1) * (r + tube), cy + Math.sin(a1) * (r + tube), cz],
      [cx + Math.cos(a0) * (r + tube), cy + Math.sin(a0) * (r + tube), cz], col);
  }
}
function starMesh(m, cx, cy, cz, r, rot) {
  for (const flip of [0, Math.PI]) {
    for (let i = 0; i < 10; i++) {
      const a0 = rot + flip + i / 10 * Math.PI * 2;
      const a1 = rot + flip + (i + 1) / 10 * Math.PI * 2;
      const r0 = i % 2 ? r * 0.45 : r, r1 = (i + 1) % 2 ? r * 0.45 : r;
      m.tri([cx, cy, cz], [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, cz],
        [cx + Math.cos(a1) * r1, cy + Math.sin(a1) * r1, cz], [1, 0.8, 0.28]);
    }
  }
}

// ---- sky -------------------------------------------------------------------
function buildSky(cam) {
  const m = new Mesh();
  const R = 5200;
  const stops = [
    [-0.12, [0.99, 0.46, 0.22]], [0.02, [1.0, 0.58, 0.28]], [0.14, [0.97, 0.66, 0.42]],
    [0.3, [0.74, 0.58, 0.78]], [0.55, [0.36, 0.5, 0.88]], [1.0, [0.14, 0.3, 0.74]],
  ];
  const bands = [];
  for (let i = 0; i <= 42; i++) {
    const y = -0.12 + (i / 42) * 1.12;
    let a = stops[0], b = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (y >= stops[j][0] && y <= stops[j + 1][0]) { a = stops[j]; b = stops[j + 1]; break; }
    }
    const f = Math.min(1, Math.max(0, (y - a[0]) / Math.max(0.001, b[0] - a[0])));
    bands.push([y, a[1].map((c, k) => c + (b[1][k] - c) * f)]);
  }
  const segs = 24;
  for (let b = 0; b < bands.length - 1; b++) {
    const [y0, c0] = bands[b], [y1, c1] = bands[b + 1];
    for (let i = 0; i < segs; i++) {
      const a0 = i / segs * Math.PI * 2, a1 = (i + 1) / segs * Math.PI * 2;
      const warm = Math.max(0, Math.cos(a0 - Math.atan2(WORLD.sunDir[0], WORLD.sunDir[2])));
      const glow = (1 - b / bands.length) * warm * warm * 0.5;
      const col = [c0[0] + glow, c0[1] + glow * 0.55, c0[2] + glow * 0.12];
      m.quad([cam.x + Math.sin(a0) * R, cam.y + y0 * R, cam.z + Math.cos(a0) * R],
        [cam.x + Math.sin(a1) * R, cam.y + y0 * R, cam.z + Math.cos(a1) * R],
        [cam.x + Math.sin(a1) * R, cam.y + y1 * R, cam.z + Math.cos(a1) * R],
        [cam.x + Math.sin(a0) * R, cam.y + y1 * R, cam.z + Math.cos(a0) * R], col);
    }
  }
  // Sun disc + halo, low over the western mesas.
  const sx = cam.x + WORLD.sunDir[0] * 4800, sy = cam.y + WORLD.sunDir[1] * 4800,
    sz = cam.z + WORLD.sunDir[2] * 4800;
  for (const [r, col] of [[400, [1, 0.74, 0.46]], [225, [1, 0.86, 0.58]], [125, [1, 0.96, 0.8]]]) {
    for (let i = 0; i < 20; i++) {
      const a0 = i / 20 * Math.PI * 2, a1 = (i + 1) / 20 * Math.PI * 2;
      m.tri([sx, sy, sz], [sx + Math.cos(a0) * r, sy + Math.sin(a0) * r, sz + Math.cos(a0) * r * 0.4],
        [sx + Math.cos(a1) * r, sy + Math.sin(a1) * r, sz + Math.cos(a1) * r * 0.4], col);
    }
  }
  return m;
}

// ---- matrices --------------------------------------------------------------
function perspective(fov, aspect, near, far) {
  const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
function viewMatrix(cam) {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const fwd = [Math.sin(cam.heading) * cp, sp, -Math.cos(cam.heading) * cp];
  let right = [Math.cos(cam.heading), 0, Math.sin(cam.heading)];
  // Roll the horizon with the bank.
  const cb = Math.cos(cam.bank ?? 0), sb = Math.sin(cam.bank ?? 0);
  let up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  const r2 = right.map((v, i) => v * cb - up[i] * sb);
  const u2 = up.map((v, i) => up[i] * cb + right[i] * sb);
  right = r2; up = u2;
  const eye = [cam.x, cam.y, cam.z];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return [
    right[0], up[0], -fwd[0], 0,
    right[1], up[1], -fwd[1], 0,
    right[2], up[2], -fwd[2], 0,
    -dot(right, eye), -dot(up, eye), dot(fwd, eye), 1,
  ];
}
function multiply(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  }
  return out;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.gl = gl;
    const compile = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog); gl.useProgram(prog);
    this.prog = prog;
    this.aPos = gl.getAttribLocation(prog, 'aPos');
    this.aCol = gl.getAttribLocation(prog, 'aCol');
    this.uMVP = gl.getUniformLocation(prog, 'uMVP');
    this.uCam = gl.getUniformLocation(prog, 'uCam');
    this.uFog = gl.getUniformLocation(prog, 'uFog');
    this.uFogNear = gl.getUniformLocation(prog, 'uFogNear');
    this.uFogFar = gl.getUniformLocation(prog, 'uFogFar');
    this.country = this.upload(buildCountry());
    gl.enable(gl.DEPTH_TEST);
  }
  upload(mesh) {
    const gl = this.gl;
    const posBuf = gl.createBuffer(), colBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.pos), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh.col), gl.STATIC_DRAW);
    return { posBuf, colBuf, count: mesh.count };
  }
  drawMesh(mesh, mvp, cam, fog) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.uMVP, false, mvp);
    gl.uniform3f(this.uCam, cam.x, cam.y, cam.z);
    gl.uniform3f(this.uFog, ...fog.color);
    gl.uniform1f(this.uFogNear, fog.near);
    gl.uniform1f(this.uFogFar, fog.far);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
    gl.enableVertexAttribArray(this.aPos);
    gl.vertexAttribPointer(this.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.colBuf);
    gl.enableVertexAttribArray(this.aCol);
    gl.vertexAttribPointer(this.aCol, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    if (mesh !== this.country) { gl.deleteBuffer(mesh.posBuf); gl.deleteBuffer(mesh.colBuf); }
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    const w = Math.floor(this.canvas.clientWidth * dpr);
    const h = Math.floor(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
    return w / h;
  }
  draw(scene) {
    const aspect = this.resize();
    const gl = this.gl;
    const cam = scene.camera;
    const mvp = multiply(perspective(1.08, aspect, 0.5, 9000), viewMatrix(cam));
    gl.clearColor(0.98, 0.56, 0.32, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.depthMask(false);
    this.drawMesh(this.upload(buildSky(cam)), mvp, cam, { color: [0.98, 0.56, 0.32], near: 9000, far: 10000 });
    gl.depthMask(true);
    const fog = { color: [0.94, 0.54, 0.36], near: 1150, far: 5600 };
    this.drawMesh(this.country, mvp, cam, fog);
    this.drawMesh(this.upload(buildDynamic(scene)), mvp, cam, fog);
  }
  // Project a world point to screen pixels for the objective diamond.
  project(point, cam) {
    const aspect = this.canvas.clientWidth / this.canvas.clientHeight;
    const mvp = multiply(perspective(1.08, aspect, 0.5, 9000), viewMatrix(cam));
    const v = [point.x, point.y, point.z, 1];
    const clip = [0, 1, 2, 3].map(r =>
      mvp[r] * v[0] + mvp[4 + r] * v[1] + mvp[8 + r] * v[2] + mvp[12 + r] * v[3]);
    if (clip[3] <= 0) return null;
    return {
      x: (clip[0] / clip[3] * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (0.5 - clip[1] / clip[3] * 0.5) * this.canvas.clientHeight,
      behind: false,
    };
  }
}
