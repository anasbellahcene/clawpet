// Renderer entry point: wires settings, needs, the world feed and IPC actions,
// then runs the frame loop.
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
import { hasFood, renderFood, spawnFood, updateFood } from './food.js';
import { bindInput, isPointOverPet, syncClickThrough } from './input.js';
import { initNeeds, isHudVisible, renderHud, showHudFor, snapshotNeeds, tickNeeds, updateHud } from './needs.js';
import { markFxDirty, renderParticles, updateParticles } from './particles.js';
import { arriveFromDisplay, updatePhysics } from './physics.js';
import { renderPet } from './sprite.js';
import { clamp, getGroundY, getMaxX, getMinX, getPositionRatio, pointer, state } from './state.js';
import { setDisplays, setPlatforms } from './world.js';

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
  'feed-cookie': () => spawnFood('cookie'),
  'feed-fish': () => spawnFood('fish'),
  'feed-apple': () => spawnFood('apple'),
  stats: () => showHudFor(4),
};

function applySettings(settings) {
  setWalkingPaused(Boolean(settings.walkingPaused));
}

/**
 * Periodically persists the resting position (as a screen ratio) and needs,
 * so the pet comes back in the same spot and mood next launch.
 */
const SAVE_INTERVAL_SECONDS = 5;
let saveTimer = 0;
let lastSavedRatio = -1;

function periodicSave(dt) {
  saveTimer += dt;
  if (saveTimer < SAVE_INTERVAL_SECONDS) {
    return;
  }
  saveTimer = 0;

  bridge.saveNeeds(snapshotNeeds());

  if (!state.isGrounded || state.isDragging || state.platformId != null) {
    return;
  }
  const ratio = Math.round(getPositionRatio() * 1000) / 1000;
  if (Math.abs(ratio - lastSavedRatio) >= 0.005) {
    lastSavedRatio = ratio;
    bridge.savePosition(ratio);
  }
}

function drawOverlays(ctx) {
  renderFood(ctx);
  renderHud(ctx);
}

// Last known horizontal ratio, so a resize/zoom keeps the pet in the same relative spot.
let lastRatio = 0.74;
let lastFrameTime = performance.now();

function frame(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.maxDeltaSeconds);

  tickNeeds(dt);
  updateFood(dt);
  updateParticles(dt);
  updatePhysics(dt);
  updateHud(dt, pointer.active && isPointOverPet(pointer.x, pointer.y));
  syncClickThrough();
  periodicSave(dt);
  lastRatio = getPositionRatio();

  renderPet();
  renderParticles(hasFood() || isHudVisible() ? drawOverlays : null);

  requestAnimationFrame(frame);
}

function boot() {
  const settings = bridge.getSettings();

  setupCanvases();
  initNeeds(settings.needs);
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
  bridge.onPlatforms(setPlatforms);
  bridge.onDisplays(setDisplays);
  let pendingArrivalDir = 0;
  bridge.onDisplayArrived((dir) => {
    arriveFromDisplay(dir);
    // The window may resize a moment later on a display of another size.
    pendingArrivalDir = dir;
    setTimeout(() => {
      pendingArrivalDir = 0;
    }, 1000);
  });

  window.addEventListener('resize', () => {
    resizeFxCanvas();
    markFxDirty();
    if (pendingArrivalDir) {
      arriveFromDisplay(pendingArrivalDir);
      return;
    }
    const minX = getMinX();
    const maxX = getMaxX();
    state.platformId = null;
    state.x = clamp(minX + (maxX - minX) * lastRatio, minX, maxX);
    state.y = state.isGrounded ? getGroundY() : clamp(state.y, 16, getGroundY());
  });

  window.addEventListener('beforeunload', () => bridge.saveNeeds(snapshotNeeds()));

  scheduleNextBlink();
  requestAnimationFrame(frame);
}

boot();
