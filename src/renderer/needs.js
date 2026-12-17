// Hunger / energy / happiness simulation. The pet shows them through its
// face and little thought bubbles rather than a stats bar.
import { NEEDS } from './config.js';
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

/**
 * The most pressing low need, for the thought bubble: 'hungry' | 'tired' | 'sad' | null.
 */
export function mostUrgentNeed() {
  const low = [
    ['hungry', needs.satiety],
    ['tired', needs.energy],
    ['sad', needs.happiness],
  ].filter(([, value]) => value < NEEDS.lowThreshold);
  if (low.length === 0) {
    return null;
  }
  low.sort((a, b) => a[1] - b[1]);
  return low[0][0];
}
