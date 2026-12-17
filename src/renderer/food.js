// Pixel snacks that fall from the top of the screen onto the floor or a window.
import { FLOOR_PADDING, FOOD_PIXEL, FOODS, PET_WIDTH, PHYSICS } from './config.js';
import { clamp, randomRange, state } from './state.js';
import { findAnySegment, findLanding, findSupport } from './world.js';

const MAX_AGE_SECONDS = 180;
const foods = [];
let nextId = 1;

function spriteSize(kind) {
  const rows = FOODS[kind].rows;
  return { w: rows[0].length * FOOD_PIXEL, h: rows.length * FOOD_PIXEL };
}

/**
 * Drops a snack a little to the side of the pet. `x`/`bottom` are the
 * horizontal centre and the bottom edge of the sprite.
 */
export function spawnFood(kind) {
  const names = Object.keys(FOODS);
  const foodKind = FOODS[kind] ? kind : names[Math.floor(Math.random() * names.length)];
  const { h } = spriteSize(foodKind);
  const side = Math.random() < 0.5 ? -1 : 1;
  const x = clamp(state.x + PET_WIDTH / 2 + side * randomRange(90, 260), 30, window.innerWidth - 30);
  foods.push({
    id: nextId++,
    kind: foodKind,
    x,
    bottom: -10,
    h,
    vy: 0,
    landed: false,
    platformId: null,
    platformWx: 0,
    age: 0,
    spin: 0,
  });
}

export function hasLandedFood() {
  return foods.some((f) => f.landed);
}

export function getFood(id) {
  return foods.find((f) => f.id === id) || null;
}

/** The landed snack closest to the pet. */
export function nearestLandedFood() {
  const cx = state.x + PET_WIDTH / 2;
  let best = null;
  for (const f of foods) {
    if (!f.landed) continue;
    const d = Math.abs(f.x - cx) + Math.abs(f.bottom - (state.y + 40)) * 0.5;
    if (!best || d < best.d) best = { f, d };
  }
  return best ? best.f : null;
}

export function removeFood(id) {
  const i = foods.findIndex((f) => f.id === id);
  if (i >= 0) foods.splice(i, 1);
}

export function hasFood() {
  return foods.length > 0;
}

export function updateFood(dt) {
  const floorBottom = window.innerHeight - FLOOR_PADDING;

  for (let i = foods.length - 1; i >= 0; i -= 1) {
    const f = foods[i];
    f.age += dt;
    if (f.age > MAX_AGE_SECONDS) {
      foods.splice(i, 1);
      continue;
    }

    if (f.landed && f.platformId != null) {
      // Ride along with the window, or fall again if it went away.
      const any = findAnySegment(f.platformId);
      if (any && any.wx !== f.platformWx) {
        f.x += any.wx - f.platformWx;
        f.platformWx = any.wx;
      }
      const support = findSupport(f.platformId, f.x);
      if (support) {
        f.bottom = support.y;
      } else {
        f.landed = false;
        f.platformId = null;
        f.vy = 0;
      }
    }

    if (f.landed) {
      continue;
    }

    const prev = f.bottom;
    f.vy = Math.min(f.vy + PHYSICS.gravity * 0.7 * dt, 900);
    f.bottom += f.vy * dt;
    f.spin += dt;

    const p = findLanding(prev, f.bottom, f.x);
    if (p) {
      f.bottom = p.y;
      f.landed = true;
      f.platformId = p.id;
      f.platformWx = p.wx;
    } else if (f.bottom >= floorBottom) {
      f.bottom = floorBottom;
      f.landed = true;
    }
  }
}

export function renderFood(ctx) {
  for (const f of foods) {
    const def = FOODS[f.kind];
    const { w, h } = spriteSize(f.kind);
    const fade = f.age > MAX_AGE_SECONDS - 3 ? (MAX_AGE_SECONDS - f.age) / 3 : 1;
    // Little wobble while falling, a hop on landing is implied by the stop.
    const wobble = f.landed ? 0 : Math.round(Math.sin(f.spin * 10));
    const left = Math.round(f.x - w / 2) + wobble;
    const top = Math.round(f.bottom - h);

    ctx.globalAlpha = clamp(fade, 0, 1);
    def.rows.forEach((row, r) => {
      for (let c = 0; c < row.length; c += 1) {
        const color = def.colors[row[c]];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(left + c * FOOD_PIXEL, top + r * FOOD_PIXEL, FOOD_PIXEL, FOOD_PIXEL);
        }
      }
    });
  }
  ctx.globalAlpha = 1;
}
