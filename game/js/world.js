// world.js — Copper Canyon itself: one analytic heightfield everyone agrees on.
// A turquoise river bends through red mesas; three dirt strips, two towns, stone
// arches and a rail bridge sit on it. Deterministic: same canyon every load,
// no assets, no random state. Renderer, flight model and tests all read this.

export const WORLD = {
  radius: 3400,          // soft edge: turn-back warning past this
  riverHalfWidth: 95,
  waterY: 6,
  sunDir: [-0.62, 0.34, -0.71], // low in the west-northwest: golden hour
};

// The river's centreline: x as a function of z, two lazy S-bends.
export function riverX(z) {
  return Math.sin(z * 0.00105) * 520 + Math.sin(z * 0.00037 + 1.7) * 380;
}

// Small deterministic hash noise for scatter (cacti, rocks, rooftops).
export function hash2(x, z) {
  let h = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Airstrips: flat rectangles blended into the terrain. heading = runway axis.
export const STRIPS = [
  { id: 'copper', name: 'Copper Flats', x: 640, z: 1150, heading: -0.32, length: 560, width: 46, y: 128 },
  { id: 'mesa', name: 'Mesa Top', x: -980, z: -420, heading: 0.9, length: 430, width: 40, y: 352 },
  { id: 'river', name: 'Riverbend', x: 210, z: -1680, heading: 0.12, length: 500, width: 44, y: 74 },
];

export function stripLocal(strip, x, z) {
  const dx = x - strip.x, dz = z - strip.z;
  const s = Math.sin(strip.heading), c = Math.cos(strip.heading);
  // along = distance down the runway axis, across = sideways from centreline
  return { along: dx * s - dz * c, across: dx * c + dz * s };
}

export function onStrip(x, z, pad = 0) {
  for (const strip of STRIPS) {
    const { along, across } = stripLocal(strip, x, z);
    if (Math.abs(along) <= strip.length / 2 + pad && Math.abs(across) <= strip.width / 2 + pad) {
      return strip;
    }
  }
  return null;
}

// Raw mesa country before strips are flattened in.
function rawHeight(x, z) {
  const dRiver = Math.abs(x - riverX(z));
  // Canyon walls rise away from the river in terraced bands.
  const wall = smoothstep(90, 780, dRiver);
  const terrace = Math.floor(wall * 5) / 5;
  const band = wall * 0.78 + terrace * 0.22;
  let h = 4 + band * 330;
  // Rolling desert swell + distant buttes, kept out of the canyon floor.
  h += (Math.sin(x * 0.0016 + 2.1) * Math.cos(z * 0.0013 - 0.6) * 46
      + Math.sin((x + z) * 0.00071) * 58) * smoothstep(240, 900, dRiver);
  h += Math.max(0, Math.sin(x * 0.00042 - 1.2)) * Math.max(0, Math.cos(z * 0.0005 + 0.4)) * 190
     * smoothstep(700, 1600, dRiver);
  // Gentle ripples so the light has something to catch.
  h += Math.sin(x * 0.021) * Math.cos(z * 0.017) * 2.2 * smoothstep(60, 300, dRiver);
  // The riverbed itself dips under the water.
  h = h * smoothstep(30, 130, dRiver) + (-4) * (1 - smoothstep(30, 130, dRiver));
  return h;
}

export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  for (const strip of STRIPS) {
    const { along, across } = stripLocal(strip, x, z);
    const da = Math.max(0, Math.abs(along) - strip.length / 2);
    const dc = Math.max(0, Math.abs(across) - strip.width / 2);
    const d = Math.hypot(da, dc);
    const blend = 1 - smoothstep(0, 190, d);
    if (blend > 0) h = h * (1 - blend) + strip.y * blend;
  }
  return h;
}

// Colour bands for the heightfield: wet bank, sand, red rock strata, pale cap.
export function terrainColor(x, z, h, slope) {
  const dRiver = Math.abs(x - riverX(z));
  const n = hash2(Math.floor(x / 37), Math.floor(z / 37)) * 0.14 - 0.07;
  let r, g, b;
  if (h < 9 && dRiver < 150) { r = 0.86; g = 0.62; b = 0.32; }              // sandy bank
  else if (h < 60) { r = 0.8; g = 0.38; b = 0.17; }                         // canyon floor
  else if (h < 150) { r = 0.72; g = 0.27; b = 0.13; }                       // deep red strata
  else if (h < 260) { r = 0.86; g = 0.42; b = 0.17; }                       // burnt-orange band
  else if (h < 380) { r = 0.91; g = 0.55; b = 0.27; }                       // glowing caprock
  else { r = 0.95; g = 0.67; b = 0.37; }                                    // high mesa top
  if (slope > 0.55) { r *= 0.6; g *= 0.56; b *= 0.64; }                     // shadowed cliffs
  const strata = Math.sin(h * 0.09) * 0.095;                                // rock banding
  r += strata; g += strata * 0.7; b += strata * 0.4;
  // Sparse scrub-green freckles on the flats.
  if (slope < 0.25 && h > 40 && hash2(Math.floor(x / 23), Math.floor(z / 23)) > 0.86) {
    r = r * 0.55 + 0.16; g = g * 0.6 + 0.2; b *= 0.55;
  }
  return [r + n, g + n * 0.8, b + n * 0.6];
}

// Towns: hand-placed clusters of adobe boxes near the strips.
export const TOWNS = [
  { name: 'Copper Flats', x: 820, z: 980, seed: 11, houses: 26 },
  { name: 'Mesa Town', x: -1120, z: -560, seed: 29, houses: 18 },
  { name: 'Riverbend', x: 420, z: -1560, seed: 47, houses: 14 },
];

// Stone arches the ring course threads.
export const ARCHES = [
  { x: riverX(-900), z: -900, heading: 0.25, span: 120, height: 105 },
  { x: riverX(150), z: 150, heading: -0.15, span: 140, height: 120 },
  { x: riverX(1250), z: 1250, heading: 0.4, span: 110, height: 95 },
];

// Hot-air balloons drifting over the canyon (moving hazards / photo subjects).
export const BALLOONS = [
  { x: -300, y: 330, z: -300, r: 26, hue: 0, drift: 0.011, phase: 0.0 },
  { x: 420, y: 290, z: 520, r: 22, hue: 1, drift: 0.009, phase: 2.1 },
  { x: -80, y: 380, z: 980, r: 30, hue: 2, drift: 0.013, phase: 4.4 },
  { x: 150, y: 310, z: -1420, r: 24, hue: 3, drift: 0.01, phase: 1.2 },
];

export function balloonPos(b, t) {
  return {
    x: b.x + Math.sin(t * b.drift + b.phase) * 260,
    y: b.y + Math.sin(t * 0.14 + b.phase) * 14,
    z: b.z + Math.cos(t * b.drift * 0.8 + b.phase) * 200,
  };
}

// Golden stars for free flight: a lazy tour of the whole canyon.
export const STARS = [
  [-420, 300, 1500], [180, 240, 900], [720, 330, 420], [260, 210, -60],
  [-520, 420, -520], [-60, 260, -980], [430, 230, -1500], [-240, 360, -2050],
  [860, 300, -700], [1080, 420, 900], [-1250, 480, 260], [60, 520, 1900],
].map(([x, y, z], i) => ({ id: i, x, y, z, taken: false }));
