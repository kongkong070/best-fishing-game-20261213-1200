// Lantern Pier — a one-day fishing game on a little harbour pier.
//
// Cast into a cross-section bay where you can watch the fish below the
// surface, time the strike when the bobber dives, then play the fish on a
// tension meter: reel too hard and the line snaps, give it slack and it
// shakes free. Every catch is counted in the log, sold at the shop for
// coins, and spent on better bait and rods before the lanterns come on.

import { SPECIES, BAITS, RODS, QUESTS, RARITY_NAMES, RARITY_COLOURS, SURFACE_Y, FLOOR_Y, ROD_TIP, makeRng, clamp, lerp } from './data.js';
import { sfx, setMuted, isMuted, startAmbience } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = canvas.width;
const H = canvas.height;

const params = new URLSearchParams(location.search);
const rng = makeRng(Number(params.get('seed')) || (Math.random() * 1e9) | 0);
const rand = (lo, hi) => lo + rng() * (hi - lo);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

// ---------------------------------------------------------------- state
const G = {
  mode: 'title',           // title | idle | charging | flying | waiting | bite | reeling | caught | shop | dayend
  time: 0,
  clockMin: 6 * 60 + 20,   // 06:20, lanterns at 19:00
  coins: 40,
  earned: 0,
  baitIndex: 1,
  baitStock: [Infinity, 4, 1, 0],
  rodIndex: 0,
  rodsOwned: [true, false, false],
  catches: [],             // today's log entries {sp, kg, value, at}
  lifetime: 0,
  basket: [],              // unsold catches (references into catches)
  questsDone: new Set(),
  power: 0,
  powerDir: 1,
  bobber: null,            // {x, y, vx, vy, hookY, state}
  target: null,            // fish coming for the hook
  biteTimer: 0,
  nibbleTimer: 0,
  hookFish: null,          // {sp, kg, x, y, dir, fight, surge, surgeTimer, lean}
  tension: 0,
  progress: 0,
  slackTimer: 0,
  fightTime: 0,
  lastCatch: null,
  catchCardTimer: 0,
  toast: '',
  toastTimer: 0,
  holding: false,
  lean: 0,
  fish: [],
  particles: [],
  rings: [],
  floaters: [],
  buttons: [],
  day: 1,
  message: 'Hold SPACE to charge your cast.',
};

function depthY(depth) { return SURFACE_Y + 46 + depth * (FLOOR_Y - SURFACE_Y - 96); }

function spawnAmbient() {
  G.fish = [];
  for (let i = 0; i < 15; i++) {
    const sp = pick(SPECIES.slice(0, 9));
    G.fish.push({
      sp,
      x: rand(360, 1220),
      y: depthY(clamp(sp.depth + rand(-0.12, 0.12), 0.03, 0.97)),
      dir: rng() < 0.5 ? -1 : 1,
      speed: rand(14, 34) * (1.25 - sp.size / 140),
      phase: rand(0, Math.PI * 2),
      scale: rand(0.75, 1.1),
    });
  }
}
spawnAmbient();

function toast(text, seconds = 2.6) {
  G.toast = text;
  G.toastTimer = seconds;
}

function floater(x, y, text, colour = '#ffd996') {
  G.floaters.push({ x, y, text, colour, life: 1.6 });
}

function splash(x, y, n = 16, colour = '#dff4ff') {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x, y, vx: rand(-70, 70), vy: rand(-150, -30),
      life: rand(0.35, 0.8), size: rand(1.5, 3.6), colour, grav: 420,
    });
  }
  G.rings.push({ x, y: SURFACE_Y + 3, r: 6, life: 1 });
}

function sparkle(x, y, n = 14) {
  for (let i = 0; i < n; i++) {
    G.particles.push({
      x: x + rand(-26, 26), y: y + rand(-18, 18),
      vx: rand(-24, 24), vy: rand(-46, -8),
      life: rand(0.5, 1.1), size: rand(1.6, 3.4), colour: '#ffe9a8', grav: -30,
    });
  }
}

// ---------------------------------------------------------------- species roll
function rollSpecies() {
  const bait = BAITS[G.baitIndex];
  const duskBoost = G.clockMin > 17 * 60 ? 0.08 : 0;
  const weights = SPECIES.map((sp) => {
    const depthFit = 1 - Math.abs(sp.depth - bait.depthBias) * 1.15;
    let w = Math.max(0.04, depthFit) * [10, 4.2, 1.5, 0.42][sp.rarity];
    if (sp.rarity >= 2) w *= 1 + bait.rareBoost * 4 + duskBoost * 3;
    if (sp.id === 'aurora' && G.clockMin < 16 * 60) w *= 0.25;
    return w;
  });
  let total = weights.reduce((a, b) => a + b, 0);
  let roll = rng() * total;
  for (let i = 0; i < SPECIES.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return SPECIES[i];
  }
  return SPECIES[0];
}

function rollWeight(sp) {
  // Skewed toward small fish; the occasional lunker is the story of the day.
  const t = Math.pow(rng(), 1.7);
  return +(sp.kg[0] + t * (sp.kg[1] - sp.kg[0])).toFixed(2);
}

// ---------------------------------------------------------------- flow
function startDay() {
  G.clockMin = 6 * 60 + 20;
  G.catches = [];
  G.basket = [];
  G.earned = 0;
  G.questsDone = new Set();
  G.mode = 'idle';
  G.bobber = null;
  G.hookFish = null;
  G.message = 'Hold SPACE to charge your cast.';
  spawnAmbient();
}

function beginCharge() {
  if (G.mode !== 'idle') return;
  if (G.baitStock[G.baitIndex] <= 0) {
    toast(`Out of ${BAITS[G.baitIndex].name} — open the log & shop (L).`);
    sfx.denied();
    return;
  }
  G.mode = 'charging';
  G.power = 0;
  G.powerDir = 1;
}

function releaseCast() {
  if (G.mode !== 'charging') return;
  if (G.baitStock[G.baitIndex] !== Infinity) G.baitStock[G.baitIndex]--;
  const targetX = 470 + (G.power / 100) * 660;
  G.bobber = {
    x: ROD_TIP.x, y: ROD_TIP.y,
    vx: (targetX - ROD_TIP.x) / 0.85,
    vy: -330,
    targetX,
    hookY: depthY(BAITS[G.baitIndex].depthBias),
    dip: 0,
  };
  G.mode = 'flying';
  G.message = 'A fine cast… watch the bobber.';
  sfx.cast();
}

function landBobber() {
  const b = G.bobber;
  b.x = b.targetX;
  b.y = SURFACE_Y;
  splash(b.x, SURFACE_Y, 18);
  sfx.splash();
  G.mode = 'waiting';
  const sp = rollSpecies();
  G.target = {
    sp, kg: rollWeight(sp),
    x: clamp(b.x + pick([-1, 1]) * rand(230, 380), 380, 1230),
    y: depthY(sp.depth),
    phase: rand(0, 6),
    state: 'approach',
    timer: rand(1.6, 3.4),
    nibbles: 0,
  };
  G.nibbleTimer = rand(1.2, 2.4);
}

function startBite() {
  G.mode = 'bite';
  G.biteTimer = 0.95;
  G.bobber.dip = 16;
  splash(G.bobber.x, SURFACE_Y, 10);
  sfx.bite();
  G.message = 'NOW! Press SPACE to strike!';
}

function strike() {
  if (G.mode === 'waiting') {
    toast('Too soon — you scared it off. Cast again.');
    sfx.escape();
    resetLine('idle');
    return;
  }
  if (G.mode !== 'bite') return;
  const t = G.target;
  G.hookFish = {
    sp: t.sp, kg: t.kg,
    x: G.bobber.x, y: G.bobber.hookY,
    dir: rng() < 0.5 ? -1 : 1,
    surge: 0, surgeTimer: rand(1.2, 2.2),
    phase: rand(0, 6),
  };
  G.mode = 'reeling';
  // Striking in the first instant of the dive is a "perfect strike": the fish
  // is already turned toward the pier, so you start ahead and calmer.
  const perfect = G.biteTimer > 0.62;
  G.tension = perfect ? 26 : 38;
  G.progress = perfect ? 0.16 : 0.06;
  if (perfect) {
    floater(G.bobber.x, SURFACE_Y - 56, 'PERFECT STRIKE!', '#ffd166');
    sparkle(G.bobber.x, SURFACE_Y - 20, 12);
  }
  G.slackTimer = 0;
  G.fightTime = 0;
  splash(G.bobber.x, SURFACE_Y, 22);
  sfx.hook();
  G.message = 'Hooked! Hold to reel — keep tension in the green.';
}

function resetLine(mode) {
  G.mode = mode;
  G.bobber = null;
  G.target = null;
  G.hookFish = null;
  G.tension = 0;
  G.progress = 0;
  if (mode === 'idle') G.message = 'Hold SPACE to charge your cast.';
}

function landFish() {
  const f = G.hookFish;
  const value = Math.max(2, Math.round(f.kg * f.sp.coins));
  const entry = { sp: f.sp, kg: f.kg, value, at: clockText() };
  G.catches.push(entry);
  G.basket.push(entry);
  G.lifetime++;
  G.lastCatch = entry;
  G.mode = 'caught';
  G.catchCardTimer = 3.4;
  G.bobber = null;
  G.target = null;
  sparkle(330, 210, 22);
  splash(360, SURFACE_Y, 20);
  sfx.catchFanfare(f.sp.rarity);
  checkQuests();
}

function loseFish(reason) {
  if (reason === 'snap') {
    toast('The line snapped! Ease off when it surges.');
    sfx.snap();
  } else {
    toast('It shook the hook free. Keep some tension on.');
    sfx.escape();
  }
  if (G.hookFish) splash(G.hookFish.x, SURFACE_Y, 14);
  resetLine('idle');
}

function basketValue() { return G.basket.reduce((a, c) => a + c.value, 0); }

function questProgress(q) {
  if (q.kind === 'catches') return G.catches.length;
  if (q.kind === 'heaviest') return G.catches.reduce((a, c) => Math.max(a, c.kg), 0);
  if (q.kind === 'rarity') return G.catches.reduce((a, c) => Math.max(a, c.sp.rarity), 0);
  if (q.kind === 'earned') return G.earned;
  return 0;
}

function checkQuests() {
  for (const q of QUESTS) {
    if (!G.questsDone.has(q.id) && questProgress(q) >= q.goal) {
      G.questsDone.add(q.id);
      G.coins += q.reward;
      toast(`Quest done: ${q.text}  +${q.reward} coins`);
      floater(640, 120, `+${q.reward} coins`, '#ffe9a8');
      sfx.quest();
    }
  }
}

function clockText() {
  const h = Math.floor(G.clockMin / 60);
  const m = Math.floor(G.clockMin % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function endDay() {
  G.mode = 'dayend';
  sfx.bell();
}

// ---------------------------------------------------------------- update
function update(dt) {
  G.time += dt;
  if (G.toastTimer > 0) G.toastTimer -= dt;

  // The day drifts by while you fish (not on title / shop / day-end).
  if (['idle', 'charging', 'flying', 'waiting', 'bite', 'reeling', 'caught'].includes(G.mode)) {
    G.clockMin += dt * 2.6; // a full day in about five minutes
    if (G.clockMin >= 19 * 60) { G.clockMin = 19 * 60; endDay(); }
  }

  // Ambient fish cruise the bay; they shy away from a hooked fish.
  for (const f of G.fish) {
    f.phase += dt * 6;
    f.x += f.dir * f.speed * dt;
    f.y += Math.sin(G.time * 0.9 + f.phase) * 6 * dt;
    if (f.x < 350) { f.x = 350; f.dir = 1; }
    if (f.x > 1240) { f.x = 1240; f.dir = -1; }
    f.y = clamp(f.y, SURFACE_Y + 30, FLOOR_Y - 26);
  }

  for (const p of G.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.grav * dt;
  }
  G.particles = G.particles.filter((p) => p.life > 0);
  for (const r of G.rings) { r.r += dt * 46; r.life -= dt * 0.9; }
  G.rings = G.rings.filter((r) => r.life > 0);
  for (const f of G.floaters) { f.life -= dt; f.y -= dt * 34; }
  G.floaters = G.floaters.filter((f) => f.life > 0);
  if (rng() < dt * 2.2) {
    G.particles.push({ x: rand(380, 1240), y: FLOOR_Y - rand(0, 30), vx: rand(-4, 4), vy: rand(-26, -14), life: rand(1, 2.4), size: rand(1.2, 2.6), colour: 'rgba(220,245,255,.8)', grav: -6 });
  }

  if (G.mode === 'charging') {
    G.power += G.powerDir * dt * 95;
    if (G.power >= 100) { G.power = 100; G.powerDir = -1; }
    if (G.power <= 0) { G.power = 0; G.powerDir = 1; }
  }

  if (G.mode === 'flying' && G.bobber) {
    const b = G.bobber;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.vy += 780 * dt;
    if (b.y >= SURFACE_Y && b.vy > 0) landBobber();
  }

  if ((G.mode === 'waiting' || G.mode === 'bite') && G.target && G.bobber) {
    const t = G.target;
    t.phase += dt * 7;
    const hookX = G.bobber.x;
    const hookY = G.bobber.hookY;
    if (t.state === 'approach') {
      const dx = hookX - t.x;
      const dy = hookY - t.y;
      const dist = Math.hypot(dx, dy);
      const speed = 105;
      if (dist > 54) {
        t.x += (dx / dist) * speed * dt;
        t.y += (dy / dist) * speed * dt + Math.sin(t.phase) * 12 * dt;
      } else {
        t.state = 'circle';
        t.timer = rand(0.9, 1.9);
      }
    } else if (t.state === 'circle' && G.mode === 'waiting') {
      const a = G.time * 1.7 + t.phase;
      t.x = lerp(t.x, hookX + Math.cos(a) * 58, dt * 3);
      t.y = lerp(t.y, hookY + Math.sin(a) * 20, dt * 3);
      G.nibbleTimer -= dt;
      if (G.nibbleTimer <= 0) {
        G.bobber.dip = 7;
        G.rings.push({ x: G.bobber.x, y: SURFACE_Y + 3, r: 5, life: 0.8 });
        sfx.nibble();
        t.nibbles++;
        G.nibbleTimer = rand(0.7, 1.5);
        if (t.nibbles >= 2 && rng() < 0.75) startBite();
      }
      t.timer -= dt;
      if (t.timer <= 0 && G.mode === 'waiting') startBite();
    }
    if (G.bobber.dip > 0) G.bobber.dip = Math.max(0, G.bobber.dip - dt * 26);
  }

  if (G.mode === 'bite') {
    G.biteTimer -= dt;
    if (G.biteTimer <= 0) {
      toast('It spat the bait out. Watch for the dive!');
      sfx.escape();
      resetLine('idle');
    }
  }

  if (G.mode === 'reeling' && G.hookFish) {
    const f = G.hookFish;
    const rod = RODS[G.rodIndex];
    G.fightTime += dt;
    f.phase += dt * (7 + f.sp.fight * 5);
    f.surgeTimer -= dt;
    if (f.surgeTimer <= 0) {
      f.surge = rand(0.55, 0.95);
      f.surgeTimer = rand(1.5, 2.9);
      if (rng() < 0.55) f.dir *= -1;
      splash(f.x, SURFACE_Y, 8);
      sfx.strain();
    }
    if (f.surge > 0) f.surge -= dt;
    const tired = clamp(1 - G.fightTime / 26, 0.45, 1);
    const surgePower = f.surge > 0 ? f.sp.fight * 30 * tired : 0;
    const leanBonus = G.lean === -f.dir ? 0.55 : G.lean === f.dir ? 1.35 : 1;

    if (G.holding) {
      const inGreen = G.tension > 22 && G.tension < rod.line * 0.78;
      G.progress += dt * 0.115 * rod.power * (inGreen ? 1 : 0.55) * (f.surge > 0 ? 0.45 : 1);
      G.tension += dt * (24 + f.sp.fight * 20 * tired + surgePower) * leanBonus / rod.power;
      if (rng() < dt * 9) sfx.reelTick();
    } else {
      G.tension -= dt * (40 - surgePower * 0.55);
      G.progress -= dt * 0.016 * f.sp.fight * tired;
    }
    G.tension = clamp(G.tension, 0, rod.line + 14);
    G.progress = clamp(G.progress, 0, 1);

    // The fish is drawn toward the pier as progress grows; it darts sideways.
    const homeX = 392;
    const startX = G.bobber ? G.bobber.x : 900;
    const baseX = lerp(startX, homeX, G.progress);
    f.x = clamp(baseX + Math.sin(G.time * 1.6 + f.phase * 0.2) * 46 * (1 - G.progress * 0.6) + f.dir * (f.surge > 0 ? 34 : 0), 356, 1240);
    f.y = clamp(lerp(G.bobber ? G.bobber.hookY : 460, SURFACE_Y + 58, G.progress * 0.75) + Math.sin(f.phase) * 9, SURFACE_Y + 34, FLOOR_Y - 30);
    if (rng() < dt * 3) G.rings.push({ x: f.x, y: SURFACE_Y + 3, r: 5, life: 0.7 });

    if (G.tension >= rod.line) { loseFish('snap'); return; }
    if (G.tension < 5) {
      G.slackTimer += dt;
      if (G.slackTimer > 2.1) { loseFish('slack'); return; }
    } else G.slackTimer = Math.max(0, G.slackTimer - dt * 2);
    if (G.progress >= 1) { landFish(); return; }
  }

  if (G.mode === 'caught') {
    G.catchCardTimer -= dt;
    if (G.catchCardTimer <= 0) resetLine('idle');
  }
}

// ---------------------------------------------------------------- drawing helpers
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(x, y, w, h, fill = 'rgba(16,24,43,.88)') {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  rr(x, y, w, h, 16);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,217,150,.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

function text(str, x, y, size = 18, colour = '#f4ecd9', align = 'left', weight = '600') {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

function button(x, y, w, h, label, action, opts = {}) {
  const enabled = opts.enabled !== false;
  rr(x, y, w, h, 10);
  ctx.fillStyle = enabled ? (opts.primary ? '#e8a33d' : 'rgba(255,236,200,.14)') : 'rgba(255,255,255,.06)';
  ctx.fill();
  ctx.strokeStyle = enabled ? 'rgba(255,217,150,.65)' : 'rgba(255,255,255,.14)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  text(label, x + w / 2, y + h / 2 + 1, opts.size || 16, enabled ? (opts.primary ? '#2b1c07' : '#ffe9c4') : '#7d87a3', 'center', '700');
  if (enabled) G.buttons.push({ x, y, w, h, action });
}

// Sky colour stops across the day: dawn gold → noon blue → lantern dusk.
function skyStops() {
  const t = clamp((G.clockMin - 360) / (1140 - 360), 0, 1);
  const mix = (a, b, k) => a.map((v, i) => Math.round(lerp(v, b[i], k)));
  const dawn = [[255, 183, 120], [255, 214, 170], [168, 205, 235]];
  const noon = [[110, 180, 235], [170, 220, 245], [215, 242, 250]];
  const dusk = [[64, 62, 120], [214, 110, 110], [255, 176, 102]];
  const stops = t < 0.45
    ? dawn.map((c, i) => mix(c, noon[i], t / 0.45))
    : noon.map((c, i) => mix(c, dusk[i], (t - 0.45) / 0.55));
  return stops.map((c) => `rgb(${c[0]},${c[1]},${c[2]})`);
}

function drawSky() {
  const stops = skyStops();
  const grad = ctx.createLinearGradient(0, 0, 0, SURFACE_Y);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.62, stops[1]);
  grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, SURFACE_Y + 2);

  // Sun arcs from left to right; at dusk it kisses the water.
  const t = clamp((G.clockMin - 360) / (1140 - 360), 0, 1);
  const sunX = lerp(180, 1120, t);
  const sunY = SURFACE_Y - 26 - Math.sin(t * Math.PI) * 168;
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 130);
  glow.addColorStop(0, 'rgba(255,236,180,.95)');
  glow.addColorStop(0.25, 'rgba(255,205,120,.55)');
  glow.addColorStop(1, 'rgba(255,205,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 140, sunY - 140, 280, 280);
  ctx.beginPath();
  ctx.arc(sunX, sunY, 27, 0, Math.PI * 2);
  ctx.fillStyle = t > 0.82 ? '#ff9a5c' : '#fff3c4';
  ctx.fill();

  // Clouds drift slowly.
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  const clouds = [[210, 62, 1], [520, 40, 0.8], [840, 74, 1.15], [1120, 46, 0.7]];
  for (const [cx, cy, s] of clouds) {
    const x = ((cx + G.time * 7 * s) % (W + 260)) - 130;
    for (const [dx, dy, r] of [[0, 0, 30], [34, 6, 22], [-34, 8, 20], [8, -12, 24]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * s, cy + dy * s, r * s * 1.5, r * s * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distant hills and the little lighthouse on the point.
  ctx.fillStyle = 'rgba(70,96,128,.55)';
  ctx.beginPath();
  ctx.moveTo(430, SURFACE_Y);
  ctx.quadraticCurveTo(620, 150, 830, SURFACE_Y);
  ctx.quadraticCurveTo(1010, 178, 1280, SURFACE_Y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(48,74,104,.7)';
  ctx.beginPath();
  ctx.moveTo(880, SURFACE_Y);
  ctx.quadraticCurveTo(1080, 168, 1280, SURFACE_Y);
  ctx.closePath();
  ctx.fill();

  const lx = 1188, ly = SURFACE_Y;
  ctx.fillStyle = '#f6efe2';
  ctx.beginPath();
  ctx.moveTo(lx - 13, ly); ctx.lineTo(lx - 9, ly - 86); ctx.lineTo(lx + 9, ly - 86); ctx.lineTo(lx + 13, ly);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d9534f';
  ctx.fillRect(lx - 11, ly - 66, 22, 13);
  ctx.fillRect(lx - 10, ly - 38, 20, 13);
  ctx.fillStyle = '#33415e';
  ctx.fillRect(lx - 8, ly - 100, 16, 15);
  ctx.beginPath();
  ctx.moveTo(lx - 12, ly - 100); ctx.lineTo(lx, ly - 114); ctx.lineTo(lx + 12, ly - 100);
  ctx.closePath(); ctx.fill();
  if (G.clockMin > 17 * 60) {
    const beam = ctx.createLinearGradient(lx, ly - 93, lx - 320, ly - 60);
    beam.addColorStop(0, 'rgba(255,240,180,.5)');
    beam.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(lx - 6, ly - 98);
    ctx.lineTo(lx - 330, ly - 118 + Math.sin(G.time * 0.7) * 26);
    ctx.lineTo(lx - 330, ly - 30 + Math.sin(G.time * 0.7) * 26);
    ctx.closePath(); ctx.fill();
  }

  // Gulls.
  ctx.strokeStyle = 'rgba(40,54,80,.75)';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 4; i++) {
    const gx = ((i * 340 + G.time * (16 + i * 4)) % (W + 120)) - 60;
    const gy = 58 + i * 22 + Math.sin(G.time * 1.3 + i * 2) * 7;
    const flap = Math.sin(G.time * 7 + i * 1.7) * 5;
    ctx.beginPath();
    ctx.moveTo(gx - 13, gy + flap);
    ctx.quadraticCurveTo(gx - 4, gy - 5, gx, gy);
    ctx.quadraticCurveTo(gx + 4, gy - 5, gx + 13, gy + flap);
    ctx.stroke();
  }
}

function drawWater() {
  const grad = ctx.createLinearGradient(0, SURFACE_Y, 0, H);
  grad.addColorStop(0, '#2e8fb8');
  grad.addColorStop(0.35, '#1d6f9c');
  grad.addColorStop(0.75, '#144e78');
  grad.addColorStop(1, '#0d3a5e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, SURFACE_Y, W, H - SURFACE_Y);

  // Sun rays slanting down.
  ctx.save();
  ctx.globalAlpha = 0.1;
  ctx.fillStyle = '#fff2c0';
  for (let i = 0; i < 6; i++) {
    const x = 420 + i * 150 + Math.sin(G.time * 0.4 + i) * 18;
    ctx.beginPath();
    ctx.moveTo(x, SURFACE_Y);
    ctx.lineTo(x + 52, SURFACE_Y);
    ctx.lineTo(x + 130, FLOOR_Y);
    ctx.lineTo(x + 40, FLOOR_Y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Sandy floor with dunes, shells and stones.
  ctx.fillStyle = '#d9bd8a';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, FLOOR_Y + 8);
  for (let x = 0; x <= W; x += 80) ctx.quadraticCurveTo(x + 40, FLOOR_Y - 8 + Math.sin(x * 0.02) * 6, x + 80, FLOOR_Y + 6);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(160,125,75,.5)';
  for (let i = 0; i < 26; i++) {
    const x = (i * 173) % W;
    ctx.beginPath();
    ctx.ellipse(x, FLOOR_Y + 16 + (i % 3) * 6, 9 + (i % 4) * 3, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Rocks and swaying weed.
  for (const [x, s] of [[430, 1], [700, 1.4], [980, 1.1], [1180, 0.9], [560, 0.7]]) {
    ctx.fillStyle = '#5d7183';
    ctx.beginPath();
    ctx.ellipse(x, FLOOR_Y + 2, 44 * s, 20 * s, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.beginPath();
    ctx.ellipse(x - 12 * s, FLOOR_Y - 10 * s, 18 * s, 7 * s, -0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 15; i++) {
    const x = 360 + i * 62 + Math.sin(i * 7.3) * 16;
    const hgt = 52 + ((i * 37) % 58);
    ctx.strokeStyle = i % 3 ? 'rgba(46,160,110,.85)' : 'rgba(84,200,140,.85)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (let blade = -1; blade <= 1; blade++) {
      ctx.beginPath();
      ctx.moveTo(x + blade * 7, FLOOR_Y + 8);
      ctx.quadraticCurveTo(
        x + blade * 12 + Math.sin(G.time * 1.4 + i + blade) * 9, FLOOR_Y - hgt * 0.55,
        x + blade * 16 + Math.sin(G.time * 1.4 + i * 1.3 + blade) * 15, FLOOR_Y - hgt,
      );
      ctx.stroke();
    }
  }
  // Coral fans.
  for (const [x, c] of [[640, '#ff8fab'], [1085, '#ffb26b'], [475, '#c39bff']]) {
    ctx.strokeStyle = c;
    ctx.lineWidth = 4;
    for (let a = -2; a <= 2; a++) {
      ctx.beginPath();
      ctx.moveTo(x, FLOOR_Y + 6);
      ctx.quadraticCurveTo(x + a * 13, FLOOR_Y - 26, x + a * 20, FLOOR_Y - 44 - Math.abs(a) * -4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + a * 20, FLOOR_Y - 46, 4, 0, Math.PI * 2);
      ctx.fillStyle = c;
      ctx.fill();
    }
  }
}

function drawSurface() {
  ctx.beginPath();
  for (let x = 0; x <= W; x += 16) {
    const y = SURFACE_Y + Math.sin(x * 0.045 + G.time * 2.6) * 2.6 + Math.sin(x * 0.013 - G.time * 1.4) * 2;
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(230,250,255,.9)';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 22; i++) {
    const x = ((i * 211 + G.time * 26) % (W + 80)) - 40;
    const y = SURFACE_Y + 8 + (i % 4) * 7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 16, y - 3, x + 34, y);
    ctx.stroke();
  }
  for (const r of G.rings) {
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r * 0.26, 0, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(235,250,255,${clamp(r.life, 0, 1) * 0.75})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawFish(f, scaleMul = 1) {
  const sp = f.sp;
  const size = sp.size * (f.scale || 1) * scaleMul;
  const dir = f.dir || 1;
  const wag = Math.sin(f.phase || 0) * 0.28;
  ctx.save();
  ctx.translate(f.x, f.y);
  ctx.scale(dir, 1);
  if (f.tilt) ctx.rotate(f.tilt);

  // Tail.
  ctx.save();
  ctx.translate(-size * 0.42, 0);
  ctx.rotate(wag);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size * 0.34, -size * 0.3);
  ctx.quadraticCurveTo(-size * 0.2, 0, -size * 0.34, size * 0.3);
  ctx.closePath();
  ctx.fillStyle = sp.fin;
  ctx.globalAlpha = 0.9;
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;

  // Body.
  const bodyGrad = ctx.createLinearGradient(0, -size * 0.32, 0, size * 0.32);
  bodyGrad.addColorStop(0, sp.body);
  bodyGrad.addColorStop(0.62, sp.body);
  bodyGrad.addColorStop(1, sp.belly);
  ctx.beginPath();
  ctx.moveTo(-size * 0.48, 0);
  ctx.quadraticCurveTo(-size * 0.18, -size * 0.34, size * 0.24, -size * 0.26);
  ctx.quadraticCurveTo(size * 0.52, -size * 0.1, size * 0.54, 0);
  ctx.quadraticCurveTo(size * 0.52, size * 0.12, size * 0.24, size * 0.27);
  ctx.quadraticCurveTo(-size * 0.18, size * 0.34, -size * 0.48, 0);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(10,30,50,.28)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Patterns, clipped to the body.
  ctx.save();
  ctx.clip();
  if (sp.pattern === 'spots') {
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (let i = 0; i < 9; i++) {
      ctx.beginPath();
      ctx.arc(-size * 0.34 + (i % 4) * size * 0.2, -size * 0.14 + Math.floor(i / 4) * size * 0.15, size * 0.045, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'bands') {
    ctx.fillStyle = 'rgba(255,255,255,.45)';
    for (let i = 0; i < 4; i++) ctx.fillRect(-size * 0.3 + i * size * 0.19, -size * 0.34, size * 0.075, size * 0.68);
  } else if (sp.pattern === 'stripe') {
    ctx.fillStyle = sp.fin;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(-size * 0.5, -size * 0.06, size, size * 0.11);
    ctx.globalAlpha = 1;
  } else if (sp.pattern === 'scales') {
    ctx.strokeStyle = 'rgba(255,255,255,.4)';
    ctx.lineWidth = 1.3;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(-size * 0.3 + i * size * 0.16 + (row % 2) * 5, -size * 0.14 + row * size * 0.14, size * 0.085, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.stroke();
      }
    }
  } else if (sp.pattern === 'koi') {
    ctx.fillStyle = '#ff8a5c';
    for (const [dx, dy, r] of [[-0.2, -0.08, 0.15], [0.14, 0.1, 0.12], [0.3, -0.12, 0.09]]) {
      ctx.beginPath();
      ctx.ellipse(size * dx, size * dy, size * r, size * r * 0.7, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'aurora') {
    const g = ctx.createLinearGradient(-size * 0.5, 0, size * 0.5, 0);
    g.addColorStop(0, 'rgba(122,92,255,.65)');
    g.addColorStop(0.5, 'rgba(84,216,176,.25)');
    g.addColorStop(1, 'rgba(255,120,200,.6)');
    ctx.fillStyle = g;
    ctx.fillRect(-size * 0.5, -size * 0.34, size, size * 0.68);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (let i = 0; i < 7; i++) ctx.fillRect(-size * 0.36 + i * size * 0.13, -size * 0.16 + (i % 3) * size * 0.13, 2.4, 2.4);
  }
  ctx.restore();

  // Dorsal + pectoral fins.
  ctx.beginPath();
  ctx.moveTo(-size * 0.12, -size * 0.28);
  ctx.quadraticCurveTo(size * 0.04, -size * 0.52, size * 0.22, -size * 0.26);
  ctx.quadraticCurveTo(size * 0.04, -size * 0.2, -size * 0.12, -size * 0.28);
  ctx.fillStyle = sp.fin;
  ctx.globalAlpha = 0.88;
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(size * 0.08, size * 0.14, size * 0.15, size * 0.07, 0.7 + wag * 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Gill, eye, mouth — and whiskers for the catfish.
  ctx.beginPath();
  ctx.arc(size * 0.3, 0, size * 0.17, -1.1, 1.1);
  ctx.strokeStyle = 'rgba(10,30,50,.35)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(size * 0.38, -size * 0.07, size * 0.05, 0, Math.PI * 2);
  ctx.fillStyle = '#12233a';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size * 0.4, -size * 0.09, size * 0.018, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.05, size * 0.05, 0.4, 2.4);
  ctx.strokeStyle = 'rgba(10,30,50,.5)';
  ctx.stroke();
  if (sp.id === 'catfish') {
    ctx.strokeStyle = '#ffe9a8';
    ctx.lineWidth = 2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.04 * s);
      ctx.quadraticCurveTo(size * 0.72, size * 0.14 * s, size * 0.84, size * 0.02 * s + Math.sin(f.phase || 0) * 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(size * 0.85, size * 0.02 * s + Math.sin(f.phase || 0) * 3, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe9a8';
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawPierAndAngler() {
  const deckY = SURFACE_Y - 16;
  // Posts going into the water.
  ctx.fillStyle = '#6b4a2f';
  for (const x of [26, 108, 190, 262]) ctx.fillRect(x, deckY, 15, 150);
  ctx.fillStyle = 'rgba(30,80,110,.35)';
  for (const x of [26, 108, 190, 262]) ctx.fillRect(x, SURFACE_Y + 4, 15, 130);
  // Deck planks.
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#96683f' : '#a87447';
    ctx.fillRect(i * 40, deckY - 8, 38, 14);
  }
  ctx.fillStyle = '#7c552f';
  ctx.fillRect(0, deckY + 6, 322, 7);

  // Lantern post — lit as the day fades.
  ctx.fillStyle = '#4a3826';
  ctx.fillRect(52, deckY - 118, 7, 112);
  ctx.fillRect(52, deckY - 118, 34, 6);
  const lit = G.clockMin > 16.5 * 60;
  if (lit) {
    const glow = ctx.createRadialGradient(88, deckY - 98, 2, 88, deckY - 98, 74);
    glow.addColorStop(0, 'rgba(255,214,130,.8)');
    glow.addColorStop(1, 'rgba(255,214,130,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(8, deckY - 178, 160, 160);
  }
  rr(76, deckY - 112, 24, 30, 5);
  ctx.fillStyle = lit ? '#ffd98a' : '#cfd8e4';
  ctx.fill();
  ctx.strokeStyle = '#4a3826';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Bucket with today's catch peeking out, and a tackle box.
  ctx.fillStyle = '#3f7d8c';
  ctx.beginPath();
  ctx.moveTo(150, deckY - 34); ctx.lineTo(190, deckY - 34); ctx.lineTo(184, deckY - 6); ctx.lineTo(156, deckY - 6);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#2b5763';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (G.catches.length) {
    const last = G.catches[G.catches.length - 1];
    drawFish({ sp: last.sp, x: 170, y: deckY - 40, dir: 1, phase: G.time * 5, scale: 0.62, tilt: -0.5 });
  }
  rr(96, deckY - 30, 44, 24, 5);
  ctx.fillStyle = '#b3543f';
  ctx.fill();
  ctx.fillStyle = '#8c3f2d';
  ctx.fillRect(96, deckY - 30, 44, 7);

  // The angler: hat, scarf, jacket, boots — leaning into the fight.
  const lean = G.mode === 'reeling' ? clamp(G.tension / 160, 0, 0.5) : G.mode === 'charging' ? -G.power / 420 : 0;
  const ax = 248, ay = deckY - 8;
  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(lean * 0.35);
  // Legs + boots.
  ctx.strokeStyle = '#33506e';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -52); ctx.lineTo(-9, -4); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, -52); ctx.lineTo(15, -4); ctx.stroke();
  ctx.fillStyle = '#5b3a24';
  ctx.fillRect(-19, -9, 19, 8);
  ctx.fillRect(8, -9, 20, 8);
  // Jacket.
  ctx.beginPath();
  ctx.moveTo(-15, -52);
  ctx.quadraticCurveTo(-19, -96, -8, -112);
  ctx.lineTo(14, -112);
  ctx.quadraticCurveTo(22, -88, 16, -52);
  ctx.closePath();
  ctx.fillStyle = '#e0a83c';
  ctx.fill();
  ctx.fillStyle = '#c78d27';
  ctx.fillRect(-3, -112, 6, 60);
  // Scarf.
  ctx.fillStyle = '#c94f4f';
  rr(-11, -118, 30, 11, 5); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-10, -108);
  ctx.quadraticCurveTo(-24 - Math.sin(G.time * 3) * 4, -88, -17, -70);
  ctx.lineTo(-6, -74);
  ctx.quadraticCurveTo(-10, -92, -2, -106);
  ctx.closePath(); ctx.fill();
  // Head + hat.
  ctx.beginPath();
  ctx.arc(3, -130, 15, 0, Math.PI * 2);
  ctx.fillStyle = '#f0c297';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(3, -141, 24, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#7c552f';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(3, -141, 14, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#96683f';
  ctx.fill();
  ctx.fillStyle = '#c94f4f';
  ctx.fillRect(-11, -146, 28, 5);
  // Arms reaching to the rod grip.
  ctx.strokeStyle = '#e0a83c';
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(10, -102); ctx.lineTo(38, -82); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(6, -94); ctx.lineTo(30, -70); ctx.stroke();
  ctx.fillStyle = '#f0c297';
  ctx.beginPath(); ctx.arc(39, -82, 6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Rod, bending with charge / tension. Tip is ROD_TIP when at rest.
  const bend = G.mode === 'reeling' ? clamp(G.tension / 90, 0, 1.5) : G.mode === 'charging' ? -G.power / 130 : Math.sin(G.time * 1.6) * 0.05;
  const grip = { x: ax + 39, y: ay - 82 };
  const tip = { x: ROD_TIP.x + bend * 26, y: ROD_TIP.y + bend * 34 };
  ctx.beginPath();
  ctx.moveTo(grip.x - 22, grip.y + 16);
  ctx.quadraticCurveTo(lerp(grip.x, tip.x, 0.55), lerp(grip.y, tip.y, 0.55) - 14 + bend * 30, tip.x, tip.y);
  ctx.strokeStyle = G.rodIndex === 2 ? '#5b4a8c' : '#7c552f';
  ctx.lineWidth = 4.4;
  ctx.lineCap = 'round';
  ctx.stroke();
  // Reel.
  ctx.beginPath();
  ctx.arc(grip.x + 4, grip.y + 12, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#c8d2e0';
  ctx.fill();
  ctx.strokeStyle = '#5d7183';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (G.rodIndex === 2) {
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe9a8';
    ctx.fill();
  }
  return tip;
}

function drawLine(tip) {
  ctx.strokeStyle = 'rgba(245,250,255,.92)';
  ctx.lineWidth = 1.7;
  if (G.mode === 'caught' && G.lastCatch) {
    // The prize hangs from the line beside the pier.
    const fx = 352, fy = 196 + Math.sin(G.time * 4) * 5;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + fx) / 2, Math.max(tip.y, fy) + 26, fx, fy - 14);
    ctx.stroke();
    drawFish({ sp: G.lastCatch.sp, x: fx, y: fy, dir: 1, phase: G.time * 9, scale: 1.25, tilt: 0.35 });
    return;
  }
  if (!G.bobber && G.mode !== 'reeling') {
    // Idle line dangles from the tip with the hook ready.
    const sway = Math.sin(G.time * 1.8) * 7;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo(tip.x + 16 + sway, tip.y + 62, tip.x + 8 + sway, tip.y + 104);
    ctx.stroke();
    drawBobber(tip.x + 8 + sway, tip.y + 104, 0);
    return;
  }
  if (G.mode === 'flying' && G.bobber) {
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + G.bobber.x) / 2, Math.min(tip.y, G.bobber.y) - 30, G.bobber.x, G.bobber.y);
    ctx.stroke();
    drawBobber(G.bobber.x, G.bobber.y, 0);
    return;
  }
  if (G.mode === 'reeling' && G.hookFish) {
    const f = G.hookFish;
    const mouthX = f.x + f.dir * f.sp.size * 0.5;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    const sag = clamp(46 - G.tension * 0.42, 2, 46);
    ctx.quadraticCurveTo((tip.x + mouthX) / 2, Math.max(tip.y, SURFACE_Y) + sag, mouthX, f.y);
    ctx.strokeStyle = G.tension > RODS[G.rodIndex].line * 0.82 ? 'rgba(255,120,110,.95)' : 'rgba(245,250,255,.92)';
    ctx.stroke();
    return;
  }
  if (G.bobber) {
    const b = G.bobber;
    const bobY = SURFACE_Y + Math.sin(G.time * 3.2) * 2.4 + b.dip;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + b.x) / 2, SURFACE_Y - 44, b.x, bobY - 8);
    ctx.stroke();
    // Underwater leader down to the hook and bait.
    ctx.beginPath();
    ctx.moveTo(b.x, bobY + 6);
    ctx.quadraticCurveTo(b.x + Math.sin(G.time * 1.7) * 9, (bobY + b.hookY) / 2, b.x, b.hookY);
    ctx.strokeStyle = 'rgba(230,246,255,.65)';
    ctx.stroke();
    drawBobber(b.x, bobY, b.dip);
    // Bait morsel.
    ctx.beginPath();
    ctx.arc(b.x, b.hookY + 4, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = G.baitIndex === 3 ? '#b8ff9e' : G.baitIndex === 2 ? '#ff9ec4' : '#e8d8b0';
    ctx.fill();
    if (G.baitIndex === 3) {
      const glow = ctx.createRadialGradient(b.x, b.hookY + 4, 2, b.x, b.hookY + 4, 42);
      glow.addColorStop(0, 'rgba(170,255,150,.5)');
      glow.addColorStop(1, 'rgba(170,255,150,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(b.x - 44, b.hookY - 40, 88, 88);
    }
  }
}

function drawBobber(x, y, dip) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(clamp(dip * 0.02, 0, 0.4));
  ctx.beginPath();
  ctx.arc(0, 0, 9, Math.PI, Math.PI * 2);
  ctx.fillStyle = '#e84f4f';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = 'rgba(20,40,60,.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#33415e';
  ctx.fillRect(-1.6, -17, 3.2, 9);
  ctx.beginPath();
  ctx.arc(0, -19, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd166';
  ctx.fill();
  ctx.restore();
  if (G.mode === 'bite') {
    text('!', x, y - 52 + Math.sin(G.time * 14) * 4, 44, '#ffd166', 'center', '900');
  }
}

function drawParticles() {
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fillStyle = p.colour;
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const f of G.floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    text(f.text, f.x, f.y, 24, f.colour, 'center', '800');
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- HUD
function drawHud() {
  panel(16, 14, 560, 54, 'rgba(14,22,40,.78)');
  text(`☀ ${clockText()}`, 36, 42, 23, '#ffe9c4', 'left', '800');
  text(`Day ${G.day}`, 150, 42, 17, '#aebadd');
  text(`● ${G.coins} coins`, 228, 42, 20, '#ffd166', 'left', '800');
  text(`🐟 × ${G.catches.length}`, 392, 42, 20, '#bfe9ff', 'left', '800');
  text(`basket ${basketValue()}c`, 472, 42, 16, '#aebadd');

  button(1032, 16, 150, 42, '📖 Log & Shop', () => openShop(), { size: 16 });
  button(1192, 16, 72, 42, isMuted() ? '🔇' : '🔊', () => setMuted(!isMuted()), { size: 17 });

  // Message ribbon.
  if (G.mode !== 'title' && G.mode !== 'shop' && G.mode !== 'dayend') {
    const msg = G.toastTimer > 0 ? G.toast : G.message;
    ctx.font = '600 19px Georgia, serif';
    const w = ctx.measureText(msg).width + 44;
    panel(640 - w / 2, 76, w, 40, G.toastTimer > 0 ? 'rgba(84,52,18,.88)' : 'rgba(14,22,40,.72)');
    text(msg, 640, 97, 19, G.toastTimer > 0 ? '#ffe2ae' : '#eef3ff', 'center');
  }

  // Bait chips, bottom-left.
  BAITS.forEach((bait, i) => {
    const x = 16 + i * 148;
    const selected = i === G.baitIndex;
    const stock = G.baitStock[i] === Infinity ? '∞' : G.baitStock[i];
    rr(x, H - 52, 140, 38, 10);
    ctx.fillStyle = selected ? 'rgba(232,163,61,.92)' : 'rgba(14,22,40,.78)';
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffe2ae' : 'rgba(255,217,150,.35)';
    ctx.lineWidth = selected ? 2 : 1.2;
    ctx.stroke();
    text(`${i + 1} ${bait.name} ×${stock}`, x + 70, H - 32, 14.5, selected ? '#2b1c07' : '#e8eefc', 'center', '700');
    G.buttons.push({ x, y: H - 52, w: 140, h: 38, action: () => selectBait(i) });
  });
  text(RODS[G.rodIndex].name, W - 18, H - 32, 16, '#ffe9c4', 'right', '700');

  if (G.mode === 'charging') {
    const x = 470, y = 138, w = 340;
    panel(x - 14, y - 30, w + 28, 66, 'rgba(14,22,40,.8)');
    text('CAST POWER', 640, y - 12, 15, '#aebadd', 'center', '800');
    rr(x, y + 2, w, 18, 9);
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fill();
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#7fe0a8');
    grad.addColorStop(0.65, '#ffd166');
    grad.addColorStop(1, '#ff7d6b');
    rr(x, y + 2, w * G.power / 100, 18, 9);
    ctx.fillStyle = grad;
    ctx.fill();
    // Where it will land.
    const landX = 470 + (G.power / 100) * 660;
    ctx.beginPath();
    ctx.ellipse(landX, SURFACE_Y + 4, 26, 7, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,225,160,.9)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  if (G.mode === 'reeling' && G.hookFish) {
    const rod = RODS[G.rodIndex];
    const x = 880, y = 118, w = 344;
    panel(x - 16, y - 34, w + 32, 130, 'rgba(14,22,40,.85)');
    text(`🎣 ${G.hookFish.sp.name} · ${G.hookFish.kg.toFixed(2)} kg`, x + w / 2, y - 14, 18, '#ffe9c4', 'center', '800');
    // Tension bar with the safe green band.
    rr(x, y + 4, w, 20, 10);
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    ctx.fill();
    const greenLo = 22 / rod.line * w;
    const greenHi = 0.78 * w;
    ctx.fillStyle = 'rgba(127,224,168,.5)';
    ctx.fillRect(x + greenLo, y + 4, greenHi - greenLo, 20);
    ctx.fillStyle = 'rgba(255,110,95,.55)';
    ctx.fillRect(x + greenHi, y + 4, w - greenHi, 20);
    const tx = x + clamp(G.tension / rod.line, 0, 1) * w;
    ctx.fillStyle = '#fff';
    ctx.fillRect(tx - 3, y, 6, 28);
    text('TENSION', x, y + 40, 13, '#aebadd', 'left', '800');
    text(G.tension > rod.line * 0.82 ? '⚠ LINE STRAINING!' : G.tension < 8 ? '⚠ TOO SLACK!' : 'in the green ✓',
      x + w, y + 40, 14, G.tension > rod.line * 0.82 || G.tension < 8 ? '#ff9a8a' : '#7fe0a8', 'right', '800');
    // Distance-to-pier progress.
    rr(x, y + 54, w, 14, 7);
    ctx.fillStyle = 'rgba(255,255,255,.13)';
    ctx.fill();
    rr(x, y + 54, w * G.progress, 14, 7);
    ctx.fillStyle = '#6fc3ff';
    ctx.fill();
    text('🐟 → pier', x, y + 80, 13, '#aebadd', 'left', '700');
    const leanText = G.hookFish.surge > 0
      ? `It surges ${G.hookFish.dir < 0 ? '◀ LEFT — lean D' : 'RIGHT ▶ — lean A'}!`
      : 'Hold to reel · release on a surge · A/D to lean';
    text(leanText, x + w, y + 80, 13.5, G.hookFish.surge > 0 ? '#ffd166' : '#aebadd', 'right', '700');
  }
}

function selectBait(i) {
  if (G.baitStock[i] <= 0) { toast(`No ${BAITS[i].name} left — buy more in the shop (L).`); sfx.denied(); return; }
  G.baitIndex = i;
  toast(`${BAITS[i].name} on the hook. ${BAITS[i].note}`, 1.8);
}

function openShop() {
  if (['title', 'dayend'].includes(G.mode)) return;
  if (G.mode === 'shop') { G.mode = G.hookFish ? 'reeling' : 'idle'; return; }
  G.shopReturn = ['idle', 'caught'].includes(G.mode) ? 'idle' : G.mode;
  if (G.mode !== 'idle' && G.mode !== 'caught') { toast('Land or lose this fish first!'); return; }
  resetLine('shop');
  G.mode = 'shop';
}

function drawTitle() {
  panel(56, 120, 520, 452, 'rgba(13,20,38,.9)');
  text('🏮 LANTERN PIER', 316, 178, 44, '#ffd996', 'center', '900');
  text('a fishing day on the little harbour', 316, 216, 19, '#aebadd', 'center', 'italic');
  const lines = [
    'Cast into the bay and watch the fish below.',
    'When the bobber dives — strike!',
    'Reel with hold & release, keep the tension',
    'in the green, and lean against its surges.',
    '',
    'Every catch is counted in your log.',
    'Sell the basket, buy bait and better rods,',
    'and finish the day before the lanterns are lit.',
  ];
  lines.forEach((line, i) => text(line, 316, 262 + i * 27, 18.5, '#eef3ff', 'center'));
  button(196, 492, 240, 52, '🎣 Start fishing', () => { startDay(); startAmbience(); }, { primary: true, size: 20 });
  text('SPACE / mouse · A D lean · L log & shop · 1–4 bait', 316, 566 - 8, 14.5, '#8fa0c4', 'center');
}

function drawCatchCard() {
  const c = G.lastCatch;
  if (!c) return;
  const x = 700, y = 150;
  panel(x, y, 470, 252, 'rgba(13,20,38,.92)');
  text(`✨ CATCH #${G.catches.length} COUNTED!`, x + 235, y + 38, 26, '#ffd166', 'center', '900');
  drawFish({ sp: c.sp, x: x + 235, y: y + 102, dir: 1, phase: G.time * 6, scale: 1.5 });
  text(c.sp.name, x + 235, y + 152, 27, '#ffffff', 'center', '800');
  text(`${RARITY_NAMES[c.sp.rarity]} · ${c.kg.toFixed(2)} kg · worth ${c.value} coins`, x + 235, y + 184, 18, RARITY_COLOURS[c.sp.rarity], 'center', '700');
  text(`“${c.sp.blurb}”`, x + 235, y + 214, 16.5, '#c8d4f2', 'center', 'italic');
  text(`Log: ${G.catches.length} fish today · basket ${basketValue()} coins`, x + 235, y + 240 - 6, 15, '#aebadd', 'center');
}

function drawShop() {
  panel(120, 54, 1040, 612, 'rgba(12,19,36,.94)');
  text('📖 Catch Log & Tackle Shop', 640, 94, 32, '#ffd996', 'center', '900');
  text(`${clockText()} · Day ${G.day} · ${G.coins} coins · basket worth ${basketValue()} coins · day's worth ${G.coins + basketValue()} coins`,
    640, 128, 17.5, '#c8d4f2', 'center');

  // Left: the log, species by species.
  text('TODAY’S LOG', 176, 166, 16, '#8fa0c4', 'left', '800');
  const bySpecies = new Map();
  for (const c of G.catches) {
    const row = bySpecies.get(c.sp.id) || { sp: c.sp, n: 0, kg: 0, value: 0, best: 0 };
    row.n++; row.kg += c.kg; row.value += c.value; row.best = Math.max(row.best, c.kg);
    bySpecies.set(c.sp.id, row);
  }
  let y = 196;
  if (!G.catches.length) text('No fish yet — the bay is waiting.', 176, y, 17, '#aebadd');
  for (const row of [...bySpecies.values()].sort((a, b) => b.value - a.value).slice(0, 8)) {
    drawFish({ sp: row.sp, x: 206, y, dir: 1, phase: G.time * 4 + y, scale: 0.55 });
    text(`${row.sp.name} × ${row.n}`, 244, y - 8, 17, '#ffffff', 'left', '700');
    text(`best ${row.best.toFixed(2)} kg · ${row.value} coins`, 244, y + 13, 14, RARITY_COLOURS[row.sp.rarity]);
    y += 46;
  }
  text(`Total counted: ${G.catches.length} fish · ${G.catches.reduce((a, c) => a + c.kg, 0).toFixed(1)} kg`, 176, 586, 17, '#ffe9c4', 'left', '800');
  button(176, 606, 300, 44, G.basket.length ? `💰 Sell basket (${basketValue()} coins)` : 'Basket is empty', () => {
    const v = basketValue();
    G.coins += v;
    G.earned += v;
    G.basket = [];
    floater(640, 150, `+${v} coins`, '#ffe9a8');
    sfx.coin();
    checkQuests();
  }, { primary: true, enabled: G.basket.length > 0, size: 17 });

  // Right: bait, rods, quests.
  const rx = 640;
  text('BAIT (click to buy ×3, keys 1–4 to use)', rx, 166, 16, '#8fa0c4', 'left', '800');
  BAITS.forEach((bait, i) => {
    const yy = 190 + i * 52;
    const stock = G.baitStock[i] === Infinity ? '∞' : G.baitStock[i];
    text(`${i + 1}. ${bait.name} ×${stock}${i === G.baitIndex ? '  ◀ on hook' : ''}`, rx, yy, 17.5, i === G.baitIndex ? '#ffd166' : '#ffffff', 'left', '700');
    text(bait.note, rx, yy + 19, 13.5, '#8fa0c4');
    if (bait.price > 0) {
      button(rx + 372, yy - 14, 118, 38, `Buy ${bait.price * 3}c`, () => {
        if (G.coins < bait.price * 3) { sfx.denied(); toast('Not enough coins — sell some fish!'); return; }
        G.coins -= bait.price * 3;
        G.baitStock[i] += 3;
        G.baitIndex = i;
        sfx.buy();
      }, { enabled: G.coins >= bait.price * 3, size: 15 });
    }
  });

  text('RODS', rx, 416, 16, '#8fa0c4', 'left', '800');
  RODS.forEach((rod, i) => {
    const yy = 442 + i * 46;
    text(`${rod.name}${i === G.rodIndex ? '  ◀ in hand' : ''}`, rx, yy, 17.5, i === G.rodIndex ? '#ffd166' : '#ffffff', 'left', '700');
    text(rod.note, rx, yy + 18, 13.5, '#8fa0c4');
    if (!G.rodsOwned[i]) {
      button(rx + 372, yy - 14, 118, 38, `Buy ${rod.price}c`, () => {
        if (G.coins < rod.price) { sfx.denied(); toast('Not enough coins yet.'); return; }
        G.coins -= rod.price;
        G.rodsOwned[i] = true;
        G.rodIndex = i;
        sfx.buy();
        toast(`${rod.name} in hand!`);
      }, { enabled: G.coins >= rod.price, size: 15 });
    } else if (i !== G.rodIndex) {
      button(rx + 372, yy - 14, 118, 38, 'Use rod', () => { G.rodIndex = i; sfx.buy(); }, { size: 15 });
    }
  });

  // Quests strip along the bottom of the right column.
  const nextQuest = QUESTS.find((q) => !G.questsDone.has(q.id));
  if (nextQuest) {
    const prog = questProgress(nextQuest);
    const shown = nextQuest.kind === 'heaviest' ? prog.toFixed(1) : Math.floor(prog);
    text(`⭐ Quest: ${nextQuest.text}  (${shown}/${nextQuest.goal})  → +${nextQuest.reward}c`, rx, 596, 16, '#ffe9c4', 'left', '700');
  } else {
    text('⭐ Every quest done — a legendary day!', rx, 596, 16, '#ffe9c4', 'left', '700');
  }
  button(928, 606, 196, 44, '🎣 Back to fishing', () => { G.mode = 'idle'; G.message = 'Hold SPACE to charge your cast.'; }, { primary: true, size: 16 });
  button(716, 606, 196, 44, '🏮 End the day', () => endDay(), { size: 16 });
}

function drawDayEnd() {
  panel(340, 108, 600, 500, 'rgba(12,19,36,.94)');
  text('🏮 The lanterns are lit', 640, 162, 36, '#ffd996', 'center', '900');
  text(`Day ${G.day} on Lantern Pier is done.`, 640, 202, 19, '#c8d4f2', 'center');
  const totalKg = G.catches.reduce((a, c) => a + c.kg, 0);
  const best = G.catches.reduce((a, c) => (c.kg > (a?.kg || 0) ? c : a), null);
  const rows = [
    ['Fish counted in the log', `${G.catches.length}`],
    ['Total weight', `${totalKg.toFixed(1)} kg`],
    ['Best fish', best ? `${best.sp.name} · ${best.kg.toFixed(2)} kg` : '—'],
    ['Coins in pocket', `${G.coins}`],
    ['Unsold basket', `${basketValue()} coins`],
    ['Quests finished', `${G.questsDone.size} / ${QUESTS.length}`],
    ['THE DAY WAS WORTH', `${G.coins + basketValue()} coins`],
  ];
  rows.forEach(([label, value], i) => {
    const y = 252 + i * 42;
    const last = i === rows.length - 1;
    if (last) { ctx.fillStyle = 'rgba(255,209,102,.14)'; rr(392, y - 19, 496, 38, 10); ctx.fill(); }
    text(label, 412, y, last ? 20 : 18, last ? '#ffd166' : '#c8d4f2', 'left', last ? '900' : '600');
    text(value, 868, y, last ? 22 : 19, last ? '#ffd166' : '#ffffff', 'right', '800');
  });
  if (best) drawFish({ sp: best.sp, x: 640, y: 566 - 8, dir: 1, phase: G.time * 5, scale: 1.05 });
  button(500, 592 - 44, 280, 50, '🌅 Fish another day', () => { G.day++; startDay(); }, { primary: true, size: 19 });
}

// ---------------------------------------------------------------- scene
function draw() {
  G.buttons = [];
  drawSky();
  drawWater();
  for (const f of G.fish) drawFish(f);
  if (G.target && (G.mode === 'waiting' || G.mode === 'bite')) {
    drawFish({ ...G.target, dir: G.bobber && G.target.x < G.bobber.x ? 1 : -1, scale: 1.15 });
  }
  if (G.mode === 'reeling' && G.hookFish) drawFish({ ...G.hookFish, scale: 1.3 });
  drawSurface();
  const tip = drawPierAndAngler();
  drawLine(tip);
  drawParticles();
  drawHud();
  if (G.mode === 'title') drawTitle();
  if (G.mode === 'caught') drawCatchCard();
  if (G.mode === 'shop') drawShop();
  if (G.mode === 'dayend') drawDayEnd();
}

// ---------------------------------------------------------------- input
function press() {
  startAmbience();
  if (G.mode === 'title') { startDay(); return; }
  if (G.mode === 'idle') beginCharge();
  else if (G.mode === 'waiting' || G.mode === 'bite') strike();
  else if (G.mode === 'caught') resetLine('idle');
}

function release() {
  if (G.mode === 'charging') releaseCast();
}

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  const x = (e.clientX - rect.left) * W / rect.width;
  const y = (e.clientY - rect.top) * H / rect.height;
  for (const b of G.buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) { b.action(); return; }
  }
  G.holding = true;
  press();
});
window.addEventListener('pointerup', () => { G.holding = false; release(); });

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'enter') {
    e.preventDefault();
    G.holding = true;
    press();
  } else if (key === 'a' || key === 'arrowleft') G.lean = -1;
  else if (key === 'd' || key === 'arrowright') G.lean = 1;
  else if (key === 'l' || key === 'tab') { e.preventDefault(); openShop(); }
  else if (key === 'm') setMuted(!isMuted());
  else if (['1', '2', '3', '4'].includes(key)) selectBait(Number(key) - 1);
  else if (key === 'escape' && G.mode === 'shop') { G.mode = 'idle'; }
});
window.addEventListener('keyup', (e) => {
  const key = e.key.toLowerCase();
  if (key === ' ' || key === 'enter') { G.holding = false; release(); }
  if ((key === 'a' || key === 'arrowleft') && G.lean === -1) G.lean = 0;
  if ((key === 'd' || key === 'arrowright') && G.lean === 1) G.lean = 0;
});

// ---------------------------------------------------------------- screenshot staging
// ?shot=start|hook|catch|shop&seed=1 stages a deterministic scene so the
// entry's screenshots are real renders of this code in each state.
function stageShot(name) {
  const addCatch = (id, kg, at) => {
    const sp = SPECIES.find((s) => s.id === id);
    const entry = { sp, kg, value: Math.max(2, Math.round(kg * sp.coins)), at };
    G.catches.push(entry);
    G.basket.push(entry);
    return entry;
  };
  if (name === 'start') {
    G.mode = 'title';
    G.clockMin = 17 * 60 + 40;
  } else if (name === 'hook') {
    startDay();
    G.clockMin = 16 * 60 + 50;
    addCatch('perch', 1.12, '09:12');
    addCatch('bream', 2.4, '11:03');
    addCatch('darter', 0.62, '14:27');
    G.coins = 86;
    const sp = SPECIES.find((s) => s.id === 'pikelet');
    G.bobber = { x: 905, y: SURFACE_Y, targetX: 905, hookY: depthY(0.42), dip: 0 };
    G.hookFish = { sp, kg: 3.18, x: 812, y: depthY(0.42), dir: 1, surge: 0.6, surgeTimer: 2, phase: 1.2 };
    G.mode = 'reeling';
    G.tension = 58;
    G.progress = 0.42;
    G.holding = true;
    G.message = 'Hooked! Hold to reel — keep tension in the green.';
  } else if (name === 'catch') {
    startDay();
    G.clockMin = 18 * 60 + 5;
    addCatch('perch', 1.12, '09:12');
    addCatch('bream', 2.4, '11:03');
    addCatch('darter', 0.62, '14:27');
    G.lastCatch = addCatch('koi', 3.64, '18:05');
    G.coins = 86;
    G.mode = 'caught';
    G.catchCardTimer = 999;
    G.message = 'What a fish! Press SPACE to cast again.';
  } else if (name === 'shop') {
    startDay();
    G.clockMin = 18 * 60 + 20;
    addCatch('guppy', 0.22, '07:02');
    addCatch('perch', 1.12, '09:12');
    addCatch('perch', 0.84, '09:40');
    addCatch('bream', 2.4, '11:03');
    addCatch('darter', 0.62, '14:27');
    addCatch('koi', 3.64, '16:48');
    addCatch('catfish', 5.9, '17:55');
    G.coins = 142;
    G.baitStock = [Infinity, 5, 3, 1];
    G.baitIndex = 2;
    G.questsDone = new Set(['first', 'five', 'heavy', 'rare']);
    G.mode = 'shop';
  }
}
if (params.get('shot')) stageShot(params.get('shot'));

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // Screenshot scenes hold still apart from water/fish animation.
  update(params.get('shot') ? Math.min(dt, 0.016) : dt);
  if (params.get('shot') === 'hook') { G.tension = 58; G.progress = 0.42; G.hookFish.x = 812; G.hookFish.y = depthY(0.42); }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
