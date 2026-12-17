// Shared mutable simulation state, pointer tracking and world-bounds helpers.
import { EDGE_PADDING, FLOOR_PADDING, PET_HEIGHT, PET_WIDTH } from './config.js';

export const state = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  facing: 1, // -1 = left, 1 = right

  // High-level autonomous/interactive mode:
  // 'idle' | 'walking' | 'chasing' | 'seeking' | 'eating' | 'sleeping' | 'dancing' | 'sunglasses'
  // | 'petted' | 'dash-charge' | 'dashing' | 'dash-skid'
  mode: 'idle',
  modeTimer: 2.0,
  modeElapsed: 0,
  isGrounded: true,
  isWalkingPaused: false,

  // Animation timers and visual states
  animTime: 0,
  isBlinking: false,
  isParachuting: false,
  pendingParachute: false,
  parachuteTime: 0,
  parachuteFoldTimer: 0,
  isFlipping: false,
  flipAngleDeg: 0,
  landingSquashTimer: 0,
  cheerTimer: 0,
  idleLookDir: 0,
  idleLookTimer: 1.5,

  // Particle spawn accumulators
  smokeAcc: 0,
  fxAcc: 0,
  stepDustAcc: 0,

  // Pointer, drag, click, and petting detection
  lastClickTime: 0,
  clickStreak: 0,
  pointerDown: false,
  isDragging: false,
  activePointerId: null,
  pointerStartX: 0,
  pointerStartY: 0,
  grabOffsetX: 0,
  grabOffsetY: 0,
  lastDragX: 0,
  lastDragY: 0,
  lastDragTime: 0,
  dragVelocityX: 0,
  dragVelocityY: 0,

  // Petting (rubbing mouse back and forth over the pet)
  petRubLastX: 0,
  petRubLastDir: 0,
  petRubCount: 0,
  petRubResetTimer: 0,

  // OS-level click-through sync
  isIgnoringMouse: true,

  // Standing surface: null = taskbar floor, otherwise the id of a window top edge.
  platformId: null,
  platformWx: 0, // that window's left edge last frame, to ride along when it moves
  ignorePlatformId: null, // don't re-land on the platform we just jumped off

  // Targeted jumps (climbing onto windows, reaching food)
  pendingJump: null, // { x, bottom, rocket } launched when the charge-up ends
  isRocketJump: false,
  noAirFriction: false,

  // Food seeking and cursor reactions
  targetFoodId: null,
  startleCooldown: 0,
  hungryBubbleAcc: 0,

  // Stats panel (shown while hovering the pet)
  hoverTime: 0,
  hudForcedTimer: 0,
  hudAlpha: 0,

  // Waiting for the main process to move the window to a neighbouring display
  isCrossingDisplay: false,
};

export const pointer = {
  x: -9999,
  y: -9999,
  active: false,
  speed: 0, // smoothed px/s, for startle reactions
};

/** Modes that move the pet along the ground with the walk-cycle animation. */
export const WALKING_MODES = new Set(['walking', 'chasing', 'seeking']);

export function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function getGroundY() {
  return Math.max(0, window.innerHeight - PET_HEIGHT - FLOOR_PADDING);
}

export function getMinX() {
  return EDGE_PADDING;
}

export function getMaxX() {
  return Math.max(EDGE_PADDING, window.innerWidth - PET_WIDTH - EDGE_PADDING);
}

/** Horizontal position as a 0..1 ratio of the walkable range (resolution independent). */
export function getPositionRatio() {
  const minX = getMinX();
  return (state.x - minX) / Math.max(1, getMaxX() - minX);
}
