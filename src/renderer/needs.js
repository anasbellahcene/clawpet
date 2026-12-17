// Hunger / energy / happiness simulation and the hover stats panel.
import { ICONS, NEEDS, PET_WIDTH } from './config.js';
import { clamp, state } from './state.js';

export const needs = {
  satiety: 80,
  energy: 80,
  happiness: 80,
};

const KEYS = ['satiety', 'energy', 'happiness'];

/**
 * Restores saved needs and simulates the time the app was closed: hunger and
 * mood drift down (never below a floor), while energy recovers as if resting.
 */
export function initNeeds(saved) {
  if (!saved || typeof saved !== 'object') {
    return;
  }
  for (const key of KEYS) {
    if (Number.isFinite(saved[key])) {
      needs[key] = clamp(saved[key], 0, 100);
    }
  }
  if (!Number.isFinite(saved.savedAt)) {
    return;
  }
  const hours = clamp((Date.now() - saved.savedAt) / 3600000, 0, NEEDS.maxOfflineHours);
  const drift = (value, perHour) => Math.min(value, Math.max(NEEDS.offlineFloor, value - perHour * hours));
  needs.satiety = drift(needs.satiety, NEEDS.satietyDecayPerHour);
  needs.happiness = drift(needs.happiness, NEEDS.happinessDecayPerHour);
  needs.energy = clamp(needs.energy + hours * 40, 0, 100);
}

export function snapshotNeeds() {
  return {
    satiety: Math.round(needs.satiety * 10) / 10,
    energy: Math.round(needs.energy * 10) / 10,
    happiness: Math.round(needs.happiness * 10) / 10,
    savedAt: Date.now(),
  };
}

export function changeNeed(key, delta) {
  needs[key] = clamp(needs[key] + delta, 0, 100);
}

export const isHungry = () => needs.satiety < NEEDS.lowThreshold;
export const isTired = () => needs.energy < NEEDS.lowThreshold;
export const isSad = () => needs.happiness < NEEDS.lowThreshold;

export function tickNeeds(dt) {
  const hours = dt / 3600;
  changeNeed('satiety', -NEEDS.satietyDecayPerHour * hours);

  if (state.mode === 'sleeping') {
    changeNeed('energy', (NEEDS.energySleepGainPerMinute / 60) * dt);
  } else {
    changeNeed('energy', -NEEDS.energyDecayPerHour * hours);
  }

  const moodDecay = isHungry() ? NEEDS.hungryHappinessDecayPerHour : NEEDS.happinessDecayPerHour;
  changeNeed('happiness', -moodDecay * hours);
}

/** Speed multiplier: a hungry or exhausted pet drags its feet. */
export function moveSpeedFactor() {
  if (needs.energy < 15) return 0.65;
  if (isHungry() || isTired()) return 0.8;
  return 1;
}

// ---------------------------------------------------------------- stats panel

const HUD = {
  scale: 2,
  cell: 5,
  cellGap: 1,
  cells: 10,
  pad: 6,
  rowGap: 4,
  bg: 'rgba(30, 27, 26, 0.9)',
  border: '#3A3532',
  empty: '#3A3532',
  low: '#E2483D',
};

const ROWS = [
  { key: 'satiety', icon: ICONS.apple, iconColor: '#E2483D', fill: '#F2A65A' },
  { key: 'energy', icon: ICONS.bolt, iconColor: '#FFE169', fill: '#7FD1F7' },
  { key: 'happiness', icon: ICONS.heart, iconColor: '#FF6B81', fill: '#FF6B81' },
];

/** Fades the panel in after a short hover (or while forced from the menu). */
export function updateHud(dt, isHovering) {
  state.hoverTime = isHovering ? state.hoverTime + dt : 0;
  if (state.hudForcedTimer > 0) {
    state.hudForcedTimer -= dt;
  }
  const visible = state.hoverTime > 0.45 || state.hudForcedTimer > 0;
  const target = visible && !state.isDragging ? 1 : 0;
  const step = dt / (target ? 0.15 : 0.3);
  state.hudAlpha = target > state.hudAlpha ? Math.min(1, state.hudAlpha + step) : Math.max(0, state.hudAlpha - step);
}

export function showHudFor(seconds) {
  state.hudForcedTimer = seconds;
}

export function isHudVisible() {
  return state.hudAlpha > 0;
}

function drawIcon(ctx, rows, x, y, scale, color) {
  ctx.fillStyle = color;
  for (let r = 0; r < rows.length; r += 1) {
    for (let c = 0; c < rows[r].length; c += 1) {
      if (rows[r][c] === 'X') {
        ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
      }
    }
  }
}

export function renderHud(ctx) {
  if (state.hudAlpha <= 0) {
    return;
  }
  const iconSize = 5 * HUD.scale;
  const barW = HUD.cells * (HUD.cell + HUD.cellGap) - HUD.cellGap;
  const width = HUD.pad * 2 + iconSize + 5 + barW;
  const height = HUD.pad * 2 + ROWS.length * iconSize + (ROWS.length - 1) * HUD.rowGap;

  const x = Math.round(clamp(state.x + PET_WIDTH / 2 - width / 2, 4, window.innerWidth - width - 4));
  const y = Math.round(Math.max(4, state.y - height - 16));
  const blinkOn = Math.floor(state.animTime * 3) % 2 === 0;

  ctx.globalAlpha = state.hudAlpha;
  ctx.fillStyle = HUD.border;
  ctx.fillRect(x - 2, y, width + 4, height);
  ctx.fillRect(x, y - 2, width, height + 4);
  ctx.fillStyle = HUD.bg;
  ctx.fillRect(x, y, width, height);

  ROWS.forEach((row, i) => {
    const rowY = y + HUD.pad + i * (iconSize + HUD.rowGap);
    drawIcon(ctx, row.icon, x + HUD.pad, rowY, HUD.scale, row.iconColor);

    const value = needs[row.key];
    const filled = Math.ceil((value / 100) * HUD.cells);
    const low = value < NEEDS.lowThreshold;
    for (let c = 0; c < HUD.cells; c += 1) {
      let color = HUD.empty;
      if (c < filled) {
        color = low ? (blinkOn || c < filled - 1 ? HUD.low : HUD.empty) : row.fill;
      }
      ctx.fillStyle = color;
      ctx.fillRect(x + HUD.pad + iconSize + 5 + c * (HUD.cell + HUD.cellGap), rowY + 2, HUD.cell, iconSize - 4);
    }
  });
  ctx.globalAlpha = 1;
}
