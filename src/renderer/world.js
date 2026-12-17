// The pet's world: the taskbar floor plus the visible top edges of other
// windows ("platforms", streamed from the main process) and neighbouring displays.
import { PET_HEIGHT, PET_WIDTH } from './config.js';
import { getGroundY, getMaxX, getMinX, state } from './state.js';

/** @type {{id: string, x1: number, x2: number, y: number, wx: number}[]} */
let platforms = [];

export const displays = {
  hasLeft: false,
  hasRight: false,
};

const EDGE_MARGIN = 10;

/**
 * Replaces the platform list. Edges too narrow, too close to the top of the
 * screen, or too close to the floor to stand on are dropped.
 */
export function setPlatforms(list) {
  const floorBottom = getGroundY() + PET_HEIGHT;
  platforms = (Array.isArray(list) ? list : []).filter(
    (p) =>
      p.x2 - p.x1 >= PET_WIDTH * 0.8 &&
      p.y >= PET_HEIGHT + 30 &&
      p.y <= floorBottom - PET_HEIGHT * 0.6
  );
}

export function getPlatforms() {
  return platforms;
}

export function petCenterX() {
  return state.x + PET_WIDTH / 2;
}

/** The platform segment with this id under centerX, if it still exists. */
export function findSupport(id, centerX) {
  if (id == null) {
    return null;
  }
  return platforms.find((p) => p.id === id && centerX >= p.x1 && centerX <= p.x2) || null;
}

/** Any segment of the window with this id (used to follow a window being moved). */
export function findAnySegment(id) {
  return id == null ? null : platforms.find((p) => p.id === id) || null;
}

/**
 * Highest platform crossed while falling from prevBottom to nextBottom at centerX.
 */
export function findLanding(prevBottom, nextBottom, centerX, ignoreId = null) {
  let best = null;
  for (const p of platforms) {
    if (p.id === ignoreId) continue;
    if (centerX < p.x1 + 4 || centerX > p.x2 - 4) continue;
    if (prevBottom <= p.y + 1 && nextBottom >= p.y && (!best || p.y < best.y)) {
      best = p;
    }
  }
  return best;
}

/** First surface (platform or floor) at or below `bottom` at centerX. */
export function surfaceBelow(centerX, bottom) {
  let result = { bottom: getGroundY() + PET_HEIGHT, platform: null };
  for (const p of platforms) {
    if (centerX < p.x1 + 4 || centerX > p.x2 - 4) continue;
    if (p.y >= bottom - 2 && p.y < result.bottom) {
      result = { bottom: p.y, platform: p };
    }
  }
  return result;
}

/** Top-left Y the pet should have while standing on its current surface. */
export function getSurfaceY() {
  const p = findSupport(state.platformId, petCenterX());
  return p ? p.y - PET_HEIGHT : getGroundY();
}

/** Horizontal range the pet can walk on its current surface. */
export function getWalkBounds() {
  let min = getMinX();
  let max = getMaxX();
  const p = findSupport(state.platformId, petCenterX());
  if (p) {
    min = Math.max(min, p.x1 - PET_WIDTH / 2 + EDGE_MARGIN);
    max = Math.min(max, p.x2 - PET_WIDTH / 2 - EDGE_MARGIN);
  }
  return { min, max: Math.max(min, max), onPlatform: Boolean(p) };
}

/**
 * A random platform above the pet that it could rocket-jump onto, or null.
 */
export function pickClimbTarget() {
  const petBottom = state.y + PET_HEIGHT;
  const cx = petCenterX();
  const candidates = platforms.filter(
    (p) =>
      p.id !== state.platformId &&
      p.y < petBottom - 60 &&
      p.y > 90 &&
      p.x2 - p.x1 >= PET_WIDTH + 30 &&
      Math.abs((p.x1 + p.x2) / 2 - cx) < 700
  );
  if (candidates.length === 0) {
    return null;
  }
  const p = candidates[Math.floor(Math.random() * candidates.length)];
  const margin = PET_WIDTH / 2 + 12;
  const x = p.x1 + margin + Math.random() * Math.max(0, p.x2 - p.x1 - margin * 2);
  return { x, bottom: p.y };
}

export function setDisplays(info) {
  displays.hasLeft = Boolean(info && info.hasLeft);
  displays.hasRight = Boolean(info && info.hasRight);
}
