// hud.js — the lit instrument panel, painted on a 2D canvas over the WebGL
// view: compass tape, speed + altitude tapes, a steam-gauge cluster (airspeed,
// altimeter, horizon, heading, VSI, fuel), mission card, warnings, and the
// cockpit coaming when she flies from inside. ALT / SPD / HDG always readable.

import { headingDeg, knots, feet, clamp } from './flight.js';
import { fmtTime } from './missions.js';
import { terrainHeight } from './world.js';

const INK = '#fff7e8', DIM = 'rgba(255,240,214,0.72)', GOLD = '#ffbe55';
const TEAL = '#4fe3d0', RED = '#ff5a47', PANEL = 'rgba(24,20,26,0.62)';

export function drawHud(ctx, w, h, s) {
  ctx.clearRect(0, 0, w, h);
  const p = s.plane;
  if (s.cameraMode === 'cockpit') drawCockpit(ctx, w, h, s);
  drawCompass(ctx, w, p);
  drawTape(ctx, 26, h * 0.5, knots(p), 'KT', 20, v => v % 20 === 0);
  drawTape(ctx, w - 26, h * 0.5, feet(p.y), 'FT', 200, v => v % 500 === 0, true);
  drawGaugeCluster(ctx, w, h, s);
  if (!s.title) drawMissionCard(ctx, w, s);
  drawObjective(ctx, w, h, s);
  drawWarnings(ctx, w, h, s);
  if (s.toast) drawToast(ctx, w, h, s.toast);
  if (s.title) drawTitle(ctx, w, h, s);
  if (s.result) drawResult(ctx, w, h, s.result);
}

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = PANEL; ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,85,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
}
function text(ctx, str, x, y, size, color = INK, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px "Avenir Next", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

function drawCompass(ctx, w, p) {
  const cx = w / 2, y = 34, span = Math.min(460, w * 0.44);
  panel(ctx, cx - span / 2, 12, span, 44, 10);
  const hdg = headingDeg(p);
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const deg = ((Math.round((hdg + d) / 5) * 5) % 360 + 360) % 360;
    const off = ((deg - hdg + 540) % 360) - 180;
    const x = cx + off * (span / 130);
    if (x < cx - span / 2 + 8 || x > cx + span / 2 - 8) continue;
    ctx.strokeStyle = DIM; ctx.lineWidth = deg % 45 === 0 ? 2 : 1;
    ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x, y - (deg % 45 === 0 ? 1 : 4)); ctx.stroke();
    if (names[deg]) text(ctx, names[deg], x, y + 10, 14, deg === 0 ? GOLD : INK);
    else if (deg % 30 === 0) text(ctx, String(deg / 10).padStart(2, '0'), x, y + 10, 11, DIM);
  }
  ctx.fillStyle = GOLD;
  ctx.beginPath(); ctx.moveTo(cx - 7, 14); ctx.lineTo(cx + 7, 14); ctx.lineTo(cx, 24); ctx.closePath(); ctx.fill();
  text(ctx, `HDG ${String(Math.round(hdg)).padStart(3, '0')}°`, cx, y + 34, 13, GOLD);
}

function drawTape(ctx, x, cy, value, unit, step, major, right = false) {
  const hgt = 230;
  panel(ctx, x - 30, cy - hgt / 2, 60, hgt, 10);
  const pxPer = unit === 'KT' ? 2.6 : 0.16;
  const base = Math.round(value / step) * step;
  for (let v = base - step * 8; v <= base + step * 8; v += step) {
    if (v < 0) continue;
    const y = cy - (v - value) * pxPer;
    if (y < cy - hgt / 2 + 12 || y > cy + hgt / 2 - 12) continue;
    ctx.strokeStyle = DIM; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + (right ? -26 : 14), y); ctx.lineTo(x + (right ? -14 : 26), y); ctx.stroke();
    if (major(v)) text(ctx, String(v), x + (right ? 6 : -6), y, 12, DIM);
  }
  panel(ctx, x - 34, cy - 19, 68, 38, 8);
  text(ctx, String(Math.round(value)), x, cy - 4, 19, GOLD);
  text(ctx, unit, x, cy + 12, 10, DIM);
  text(ctx, unit === 'KT' ? 'SPD' : 'ALT', x, cy - hgt / 2 - 14, 12, GOLD);
}

function gauge(ctx, cx, cy, r, label, frac, value, color = GOLD) {
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(16,14,20,0.88)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,220,170,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
    ctx.strokeStyle = i % 5 === 0 ? INK : DIM; ctx.lineWidth = i % 5 === 0 ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r - 5), cy + Math.sin(a) * (r - 5));
    ctx.lineTo(cx + Math.cos(a) * (r - (i % 5 === 0 ? 12 : 9)), cy + Math.sin(a) * (r - (i % 5 === 0 ? 12 : 9)));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(a) * (r - 13), cy + Math.sin(a) * (r - 13)); ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill();
  text(ctx, label, cx, cy + r * 0.52, 10, DIM);
  text(ctx, value, cx, cy + r * 0.78, 12, INK);
}

function horizon(ctx, cx, cy, r, p) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy); ctx.rotate(-p.bank);
  const pitchPx = clamp(p.pitch, -0.6, 0.6) * r * 1.15;
  ctx.fillStyle = '#3d7ab8'; ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#b45a30'; ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-r * 1.6, pitchPx); ctx.lineTo(r * 1.6, pitchPx); ctx.stroke();
  for (const d of [-20, -10, 10, 20]) {
    const y = pitchPx - d * r / 42;
    ctx.beginPath(); ctx.moveTo(-r * 0.34, y); ctx.lineTo(r * 0.34, y); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,220,170,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  // Fixed aeroplane symbol.
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.2, cy); ctx.lineTo(cx - r * 0.2, cy + 6);
  ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.2, cy); ctx.lineTo(cx + r * 0.2, cy + 6);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill();
  text(ctx, 'ATT', cx, cy + r * 0.72, 10, DIM);
}

function drawGaugeCluster(ctx, w, h, s) {
  const p = s.plane;
  const gw = Math.min(430, w * 0.52), gh = 118;
  const x = w / 2 - gw / 2, y = h - gh - 14;
  panel(ctx, x, y, gw, gh, 16);
  const cy = y + 52, r = 40;
  const xs = [x + gw * 0.13, x + gw * 0.32, x + gw * 0.5, x + gw * 0.68, x + gw * 0.87];
  gauge(ctx, xs[0], cy, r, 'AIRSPEED KT', knots(p) / 160, String(Math.round(knots(p))));
  gauge(ctx, xs[1], cy, r, 'ALT FT', (feet(p.y) % 1000) / 1000,
    String(Math.round(feet(p.y))), TEAL);
  horizon(ctx, xs[2], cy, r + 3, p);
  gauge(ctx, xs[3], cy, r, 'VSI', 0.5 + clamp(p.vy * 3.281 * 60 / 4000, -0.5, 0.5),
    `${p.vy >= 0 ? '+' : ''}${Math.round(p.vy * 197)}`, p.vy < -4 ? RED : TEAL);
  gauge(ctx, xs[4], cy, r, 'FUEL', p.fuel / 100, `${Math.round(p.fuel)}%`,
    p.fuel < 18 ? RED : GOLD);
  // Throttle / gear / flaps / hull strip under the gauges.
  const by = y + gh - 17;
  text(ctx, 'THR', x + 44, by, 11, DIM, 'right');
  ctx.fillStyle = 'rgba(255,247,232,0.18)';
  ctx.fillRect(x + 52, by - 5, 104, 10);
  ctx.fillStyle = GOLD; ctx.fillRect(x + 52, by - 5, 104 * p.throttle, 10);
  text(ctx, p.gear ? 'GEAR ▼' : 'GEAR ▲', x + gw * 0.46, by, 12, p.gear ? TEAL : DIM);
  text(ctx, `FLAPS ${['UP', '½', 'FULL'][p.flaps]}`, x + gw * 0.63, by, 12,
    p.flaps ? GOLD : DIM);
  text(ctx, `HULL ${Math.round(p.hull)}%`, x + gw * 0.82, by, 12,
    p.hull < 45 ? RED : INK);
}

function drawMissionCard(ctx, w, s) {
  if (!s.mission) return;
  const x = 18, y = 70, cw = Math.min(330, w * 0.36);
  panel(ctx, x, y, cw, 104, 14);
  text(ctx, `${s.mission.icon} ${s.mission.name.toUpperCase()}`, x + 16, y + 22, 16, GOLD, 'left');
  text(ctx, s.goalText, x + 16, y + 48, 15, INK, 'left');
  const agl = Math.max(0, Math.round(feet(s.plane.y - terrainHeight(s.plane.x, s.plane.z))));
  text(ctx, `⏱ ${fmtTime(s.elapsed)}   ·   ${agl} ft AGL   ·   score ${s.liveScore}`,
    x + 16, y + 74, 13, DIM, 'left');
  text(ctx, s.cameraMode === 'cockpit' ? 'COCKPIT · C camera' : s.cameraMode === 'tower' ? 'TOWER · C camera' : 'CHASE · C camera',
    x + 16, y + 94, 11, DIM, 'left');
}

function drawObjective(ctx, w, h, s) {
  if (!s.objectiveScreen || s.title) return;
  const { x, y } = s.objectiveScreen;
  const cx = clamp(x, 70, w - 70), cy = clamp(y, 110, h - 170);
  const pulse = 1 + Math.sin(s.time * 4) * 0.12;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.PI / 4); ctx.scale(pulse, pulse);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 3;
  ctx.strokeRect(-13, -13, 26, 26);
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill();
  if (s.objective) {
    const d = Math.round(Math.hypot(s.objective.x - s.plane.x, s.objective.z - s.plane.z));
    text(ctx, `${s.objective.label} · ${d} m`, cx, cy + 34, 13, GOLD);
  }
}

function drawWarnings(ctx, w, h, s) {
  const p = s.plane, warns = [];
  if (p.stall) warns.push(['STALL', RED]);
  if (p.fuel <= 0.5) warns.push(['FUEL EMPTY — GLIDE HER IN', RED]);
  else if (p.fuel < 16) warns.push(['LOW FUEL', GOLD]);
  if (!p.gear && !p.onGround && p.y - terrainHeight(p.x, p.z) < 85 && p.vy < -1) {
    warns.push(['GEAR UP', GOLD]);
  }
  if (p.outOfBounds) warns.push(['TURN BACK — EDGE OF THE CANYON', GOLD]);
  if (p.hull < 40 && !p.crashed) warns.push(['HULL BENT — LAND GENTLY', RED]);
  warns.forEach(([msg, col], i) => {
    if (col === RED && Math.floor(s.time * 3) % 2 === 0 && msg === 'STALL') return;
    const y = h * 0.3 + i * 34;
    panel(ctx, w / 2 - 150, y - 15, 300, 30, 9);
    text(ctx, `⚠ ${msg}`, w / 2, y, 15, col);
  });
}

function drawToast(ctx, w, h, toast) {
  panel(ctx, w / 2 - 230, h * 0.2 - 24, 460, 48, 14);
  text(ctx, toast, w / 2, h * 0.2, 19, GOLD);
}

function drawTitle(ctx, w, h, s) {
  // Cover pose: big title over the live canyon, sortie list beneath.
  const cx = w / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(60,20,0,0.65)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 4;
  text(ctx, 'COPPER CANYON', cx, h * 0.19, Math.min(72, w * 0.062), '#fff3da', 'center', 900);
  text(ctx, 'C O U R I E R', cx, h * 0.19 + Math.min(58, w * 0.05), Math.min(40, w * 0.036), GOLD, 'center', 900);
  ctx.restore();
  text(ctx, 'golden-hour mail runs over red mesas · 4 sorties · cockpit or chase',
    cx, h * 0.19 + Math.min(104, w * 0.09), 16, INK);
}

function drawResult(ctx, w, h, r) {
  const cw = 460, ch = 300, x = w / 2 - cw / 2, y = h / 2 - ch / 2;
  panel(ctx, x, y, cw, ch, 20);
  text(ctx, r.crashed ? 'SHE\'S DOWN' : 'SORTIE COMPLETE', w / 2, y + 42, 26, r.crashed ? RED : GOLD, 'center', 900);
  text(ctx, r.grade, w / 2, y + 118, 84, GOLD, 'center', 900);
  text(ctx, `${r.score} / 1000`, w / 2, y + 168, 18, INK);
  r.lines.forEach((line, i) => text(ctx, line, w / 2, y + 202 + i * 24, 15, DIM));
  text(ctx, 'Enter — fly again · Esc — sortie board', w / 2, y + ch - 24, 13, TEAL);
}

function drawCockpit(ctx, w, h, s) {
  const p = s.plane;
  // Coaming, pillars and the nose, framing the gauges as a real panel.
  const grad = ctx.createLinearGradient(0, h * 0.58, 0, h);
  grad.addColorStop(0, 'rgba(38,28,30,0)');
  grad.addColorStop(0.35, 'rgba(38,28,30,0.92)');
  grad.addColorStop(1, '#241c20');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, h); ctx.lineTo(0, h * 0.74);
  ctx.quadraticCurveTo(w * 0.5, h * 0.6, w, h * 0.74);
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,85,0.4)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, h * 0.74);
  ctx.quadraticCurveTo(w * 0.5, h * 0.6, w, h * 0.74); ctx.stroke();
  for (const side of [0, 1]) {
    ctx.fillStyle = '#2c2226';
    ctx.beginPath();
    const x0 = side ? w : 0, x1 = side ? w * 0.93 : w * 0.07;
    ctx.moveTo(x0, 0); ctx.lineTo(x1, 0); ctx.lineTo(side ? w * 0.97 : w * 0.03, h * 0.76);
    ctx.lineTo(x0, h * 0.76); ctx.closePath(); ctx.fill();
  }
  // Yoke that moves with the pilot's hand.
  const yx = w / 2 + p.bank * 90, yy = h - 168 + p.pitch * 60;
  ctx.strokeStyle = '#171216'; ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(w / 2, h - 60); ctx.lineTo(yx, yy); ctx.stroke();
  ctx.strokeStyle = '#3a2c30'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.arc(yx, yy, 44, Math.PI * 0.15, Math.PI * 0.85, false); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(yx - 44, yy + 14); ctx.lineTo(yx + 44, yy + 14); ctx.stroke();
  // Radio stack + placard.
  panel(ctx, w * 0.78, h - 196, 150, 62, 10);
  text(ctx, 'COPPER TWR 118.7', w * 0.78 + 75, h - 176, 12, TEAL);
  text(ctx, `SQUAWK 1200 · ${Math.round(knots(p))} KT`, w * 0.78 + 75, h - 152, 12, DIM);
  panel(ctx, w * 0.1, h - 196, 150, 62, 10);
  text(ctx, 'N-COPPER · MAIL', w * 0.1 + 75, h - 176, 12, GOLD);
  text(ctx, `HDG ${String(Math.round(headingDeg(p))).padStart(3, '0')}° · ALT ${Math.round(feet(p.y))}`,
    w * 0.1 + 75, h - 152, 12, INK);
}
