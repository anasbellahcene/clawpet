// Renderer entry point: wires settings and IPC actions, then runs the frame loop.
import { PHYSICS } from './config.js';
import {
  resetPosition,
  scheduleNextBlink,
  setWalkingPaused,
  triggerBackflip,
  triggerDance,
  triggerJump,
  triggerParachuteDrop,
  triggerPetted,
  triggerRocketDash,
  triggerSleep,
  triggerSunglasses,
} from './actions.js';
import { resizeFxCanvas, setupCanvases } from './dom.js';
import { bindInput, syncClickThrough } from './input.js';
import { markFxDirty, renderParticles, updateParticles } from './particles.js';
import { updatePhysics } from './physics.js';
import { renderPet } from './sprite.js';
import { clamp, getGroundY, getMaxX, getMinX, getPositionRatio, state } from './state.js';

const bridge = window.clawpet;

const ACTIONS = {
  jump: triggerJump,
  parachute: () => triggerParachuteDrop(false),
  dash: () => triggerRocketDash(),
  dance: triggerDance,
  sunglasses: triggerSunglasses,
  backflip: triggerBackflip,
  sleep: triggerSleep,
  love: triggerPetted,
  reset: () => resetPosition(),
};

function applySettings(settings) {
  setWalkingPaused(Boolean(settings.walkingPaused));
}

/**
 * Persists the resting position (as a screen ratio) a few seconds after the
 * pet settles, so it reappears in the same spot next launch.
 */
const POSITION_SAVE_INTERVAL = 4;
let positionSaveTimer = 0;
let lastSavedRatio = -1;

function maybeSavePosition(dt) {
  positionSaveTimer += dt;
  if (positionSaveTimer < POSITION_SAVE_INTERVAL) {
    return;
  }
  positionSaveTimer = 0;

  if (!state.isGrounded || state.isDragging) {
    return;
  }
  const ratio = Math.round(getPositionRatio() * 1000) / 1000;
  if (Math.abs(ratio - lastSavedRatio) >= 0.005) {
    lastSavedRatio = ratio;
    bridge.savePosition(ratio);
  }
}

// Last known horizontal ratio, so a resize/zoom keeps the pet in the same relative spot.
let lastRatio = 0.74;
let lastFrameTime = performance.now();

function frame(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.maxDeltaSeconds);

  updateParticles(dt);
  updatePhysics(dt);
  syncClickThrough();
  maybeSavePosition(dt);
  lastRatio = getPositionRatio();

  renderPet();
  renderParticles();

  requestAnimationFrame(frame);
}

function boot() {
  const settings = bridge.getSettings();

  setupCanvases();
  resetPosition(settings.positionRatio);
  lastSavedRatio = settings.positionRatio;
  applySettings(settings);
  bindInput();

  bridge.onAction((action) => {
    const handler = ACTIONS[action];
    if (handler) {
      handler();
    }
  });
  bridge.onSettingsChanged(applySettings);

  window.addEventListener('resize', () => {
    resizeFxCanvas();
    markFxDirty();
    const minX = getMinX();
    const maxX = getMaxX();
    state.x = clamp(minX + (maxX - minX) * lastRatio, minX, maxX);
    state.y = state.isGrounded ? getGroundY() : clamp(state.y, 16, getGroundY());
  });

  scheduleNextBlink();
  requestAnimationFrame(frame);
}

boot();
