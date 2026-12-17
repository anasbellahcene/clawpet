// Pointer/keyboard interaction: click-through sync, clicks, drag & throw, petting.
import { BEHAVIOR, HIT_PADDING, PET_HEIGHT, PET_WIDTH, PHYSICS } from './config.js';
import {
  setMode,
  startle,
  triggerBackflip,
  triggerJump,
  triggerParachuteDrop,
  triggerPetted,
  wakeFromSleep,
} from './actions.js';
import { petEl } from './dom.js';
import { spawnDustBurst } from './particles.js';
import { clamp, getGroundY, getMaxX, getMinX, pointer, randomRange, state } from './state.js';
import { petCenterX, surfaceBelow } from './world.js';

const STARTLE_SPEED = 2600; // px/s
const STARTLE_RADIUS = 90;
let lastMoveTime = 0;

const bridge = window.clawpet;

/**
 * Toggles OS-level click-through only when the state actually changes.
 */
function setMouseIgnore(shouldIgnore) {
  if (state.isIgnoringMouse === shouldIgnore) {
    return;
  }
  state.isIgnoringMouse = shouldIgnore;
  bridge.setIgnoreMouseEvents(shouldIgnore);
}

/**
 * Hit-tests strictly against the mascot's body bounds so empty space around
 * the parachute or FX remains click-through on Windows.
 */
export function isPointOverPet(clientX, clientY) {
  return (
    clientX >= state.x - HIT_PADDING &&
    clientX <= state.x + PET_WIDTH + HIT_PADDING &&
    clientY >= state.y - HIT_PADDING &&
    clientY <= state.y + PET_HEIGHT + HIT_PADDING
  );
}

/**
 * Keeps the window interactive only while the cursor is over the pet
 * (the pet moves on its own, so this runs every frame too).
 */
export function syncClickThrough() {
  if (state.pointerDown || state.isDragging) {
    setMouseIgnore(false);
    return;
  }

  if (!pointer.active) {
    setMouseIgnore(true);
    return;
  }

  setMouseIgnore(!isPointOverPet(pointer.x, pointer.y));
}

/**
 * Detects gentle back-and-forth mouse rubbing over the pet to trigger petting.
 */
function trackPettingGesture(clientX, clientY) {
  if (state.pointerDown || state.isDragging || !state.isGrounded) {
    return;
  }

  if (!isPointOverPet(clientX, clientY)) {
    return;
  }

  const dx = clientX - state.petRubLastX;
  if (Math.abs(dx) < 8) {
    return;
  }

  const dir = Math.sign(dx);
  if (state.petRubLastDir !== 0 && dir !== state.petRubLastDir) {
    state.petRubCount += 1;
    state.petRubResetTimer = 1.1;

    if (state.petRubCount >= 3 && state.mode !== 'petted') {
      state.petRubCount = 0;
      triggerPetted();
    }
  }

  state.petRubLastX = clientX;
  state.petRubLastDir = dir;
}

/** A cursor whooshing right past the pet makes it jump with a "!". */
function maybeStartle() {
  if (pointer.speed < STARTLE_SPEED || state.startleCooldown > 0 || state.pointerDown) {
    return;
  }
  if (!state.isGrounded || !['idle', 'walking', 'sleeping'].includes(state.mode)) {
    return;
  }
  const dx = pointer.x - petCenterX();
  const dy = pointer.y - (state.y + PET_HEIGHT / 2);
  if (Math.hypot(dx, dy) < STARTLE_RADIUS) {
    state.startleCooldown = 6;
    startle();
  }
}

function onPointerDown(event) {
  if (event.button !== 0) {
    return;
  }

  event.preventDefault();
  setMouseIgnore(false);

  state.pointerDown = true;
  state.isDragging = false;
  state.activePointerId = event.pointerId;
  state.pointerStartX = event.clientX;
  state.pointerStartY = event.clientY;
  state.grabOffsetX = event.clientX - state.x;
  state.grabOffsetY = event.clientY - state.y;
  state.lastDragX = event.clientX;
  state.lastDragY = event.clientY;
  state.lastDragTime = performance.now();
  state.dragVelocityX = 0;
  state.dragVelocityY = 0;

  petEl.setPointerCapture(event.pointerId);
}

function onPointerMove(event) {
  if (!state.pointerDown || event.pointerId !== state.activePointerId) {
    return;
  }

  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;

  const distance = Math.hypot(event.clientX - state.pointerStartX, event.clientY - state.pointerStartY);

  if (!state.isDragging && distance >= BEHAVIOR.dragThresholdPx) {
    state.isDragging = true;
    state.isGrounded = false;
    state.isParachuting = false;
    state.pendingParachute = false;
    state.parachuteFoldTimer = 0;
    state.isFlipping = false;
    state.flipAngleDeg = 0;
    setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
    state.vx = 0;
    state.vy = 0;
  }

  if (!state.isDragging) {
    return;
  }

  // Smoothed drag velocity so releasing the pet "throws" it.
  const now = performance.now();
  const dt = Math.max((now - state.lastDragTime) / 1000, 0.004);
  const instantVx = (event.clientX - state.lastDragX) / dt;
  const instantVy = (event.clientY - state.lastDragY) / dt;
  state.dragVelocityX = state.dragVelocityX * 0.65 + instantVx * 0.35;
  state.dragVelocityY = state.dragVelocityY * 0.65 + instantVy * 0.35;

  state.x = clamp(event.clientX - state.grabOffsetX, getMinX(), getMaxX());
  state.y = clamp(event.clientY - state.grabOffsetY, 16, getGroundY());
  state.lastDragX = event.clientX;
  state.lastDragY = event.clientY;
  state.lastDragTime = now;
}

function releaseDrag() {
  // Whatever is right under the pet: a window top edge or the floor.
  const below = surfaceBelow(petCenterX(), state.y + PET_HEIGHT - 6);
  const heightAboveSurface = below.bottom - (state.y + PET_HEIGHT);
  state.platformId = null;

  if (heightAboveSurface <= 6 && Math.abs(state.dragVelocityY) < 400) {
    state.y = below.bottom - PET_HEIGHT;
    state.platformId = below.platform ? below.platform.id : null;
    state.platformWx = below.platform ? below.platform.wx : 0;
    state.vx = 0;
    state.vy = 0;
    state.isGrounded = true;
    state.landingSquashTimer = BEHAVIOR.landingSquashSeconds;
    spawnDustBurst(state.x + PET_WIDTH / 2, below.bottom, 3);
  } else if (heightAboveSurface >= PHYSICS.parachuteDeployHeight && Math.abs(state.dragVelocityX) < 520) {
    // High, gentle drop automatically deploys the parachute
    state.vx = clamp(state.dragVelocityX * 0.2, -160, 160);
    state.vy = 20;
    state.isGrounded = false;
    triggerParachuteDrop(true);
  } else {
    // Throw
    state.vx = clamp(state.dragVelocityX * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
    state.vy = clamp(state.dragVelocityY * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
    state.isGrounded = false;
  }
}

/**
 * Click: wake if sleeping; double-click -> parachute; every 4th click -> backflip; otherwise jump.
 */
function handleClick() {
  const now = performance.now();
  const isDoubleClick = now - state.lastClickTime <= BEHAVIOR.doubleClickWindowMs;
  state.lastClickTime = now;

  if (state.mode === 'sleeping') {
    wakeFromSleep();
  } else if (isDoubleClick || (!state.isGrounded && !state.isParachuting)) {
    state.clickStreak = 0;
    triggerParachuteDrop(false);
  } else {
    state.clickStreak += 1;
    if (state.clickStreak >= 4) {
      state.clickStreak = 0;
      triggerBackflip();
    } else {
      triggerJump();
    }
  }
}

function finishPointerInteraction(event) {
  if (!state.pointerDown || event.pointerId !== state.activePointerId) {
    return;
  }

  const wasDragging = state.isDragging;

  if (petEl.hasPointerCapture(event.pointerId)) {
    petEl.releasePointerCapture(event.pointerId);
  }

  state.pointerDown = false;
  state.isDragging = false;
  state.activePointerId = null;

  if (wasDragging) {
    releaseDrag();
  } else {
    handleClick();
  }

  syncClickThrough();
}

export function bindInput() {
  window.addEventListener('mousemove', (event) => {
    const now = performance.now();
    const dt = (now - lastMoveTime) / 1000;
    if (pointer.active && dt > 0 && dt < 0.1) {
      const instant = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) / dt;
      pointer.speed = pointer.speed * 0.6 + instant * 0.4;
    } else {
      pointer.speed = 0;
    }
    lastMoveTime = now;

    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
    maybeStartle();
    syncClickThrough();
    trackPettingGesture(event.clientX, event.clientY);
  });

  window.addEventListener('mouseleave', () => {
    pointer.active = false;
    syncClickThrough();
  });

  window.addEventListener('blur', () => {
    if (!state.isDragging) {
      pointer.active = false;
      setMouseIgnore(true);
    }
  });

  petEl.addEventListener('pointerdown', onPointerDown);
  petEl.addEventListener('pointermove', onPointerMove);
  petEl.addEventListener('pointerup', finishPointerInteraction);
  petEl.addEventListener('pointercancel', finishPointerInteraction);

  petEl.addEventListener('keydown', (event) => {
    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault();
      triggerJump();
    }
  });

  petEl.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    bridge.showContextMenu();
  });
}
