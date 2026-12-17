const { ipcRenderer } = require('electron');

// DOM references
const petEl = document.getElementById('pet');
const shadowEl = document.getElementById('pet-shadow');

// Geometry and physics tuning constants (pixels / seconds)
const PET_WIDTH = 84;
const PET_HEIGHT = 57;
const SHADOW_WIDTH = 64;
const FLOOR_PADDING = 10;
const EDGE_PADDING = 16;
const HIT_PADDING = 8;

const PHYSICS = {
  gravity: 1750,
  jumpVelocity: -580,
  walkSpeed: 78,
  wallBounce: 0.45,
  airHorizontalFriction: 2.2,
  maxThrowSpeed: 720,
  maxDeltaSeconds: 0.05,
};

const BEHAVIOR = {
  minIdleSeconds: 1.4,
  maxIdleSeconds: 4.2,
  minWalkSeconds: 1.8,
  maxWalkSeconds: 4.8,
  landingSquashMs: 170,
  dragThresholdPx: 6,
};

const BLINK = {
  minIntervalMs: 2200,
  maxIntervalMs: 5600,
  durationMs: 130,
  doubleBlinkChance: 0.18,
  doubleBlinkGapMs: 140,
};

// Pet runtime state
const state = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  facing: 1, // -1 = left, 1 = right
  mode: 'idle', // 'idle' | 'walking'
  modeTimer: 2.0,
  isGrounded: true,
  isWalkingPaused: false,

  // Pointer and drag tracking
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
  dragTiltDeg: 0,

  // Click-through state synchronized with Electron main process
  isIgnoringMouse: true,
};

// Last known cursor position for continuous hit-testing
const pointer = {
  x: -9999,
  y: -9999,
  active: false,
};

let landingTimeoutId = null;
let lastFrameTime = performance.now();

/**
 * Utility helpers
 */
function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getGroundY() {
  return Math.max(0, window.innerHeight - PET_HEIGHT - FLOOR_PADDING);
}

function getMinX() {
  return EDGE_PADDING;
}

function getMaxX() {
  return Math.max(EDGE_PADDING, window.innerWidth - PET_WIDTH - EDGE_PADDING);
}

/**
 * Updates Electron OS-level mouse event pass-through only when state changes.
 */
function setMouseIgnore(shouldIgnore) {
  if (state.isIgnoringMouse === shouldIgnore) {
    return;
  }

  state.isIgnoringMouse = shouldIgnore;
  if (shouldIgnore) {
    ipcRenderer.send('set-ignore-mouse-events', true, { forward: true });
  } else {
    ipcRenderer.send('set-ignore-mouse-events', false);
  }
}

/**
 * Checks whether screen coordinates fall inside the pet's interactive hitbox.
 */
function isPointOverPet(clientX, clientY) {
  return (
    clientX >= state.x - HIT_PADDING &&
    clientX <= state.x + PET_WIDTH + HIT_PADDING &&
    clientY >= state.y - HIT_PADDING &&
    clientY <= state.y + PET_HEIGHT + HIT_PADDING
  );
}

/**
 * Synchronizes click-through state based on pointer location and drag status.
 */
function syncClickThrough() {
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
 * Places the pet near the bottom-right area of the screen.
 */
function resetPosition() {
  state.x = clamp(window.innerWidth * 0.72, getMinX(), getMaxX());
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.isGrounded = true;
  state.mode = 'idle';
  state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
  state.dragTiltDeg = 0;
  clearLandingSquash();
  updateAnimationClasses();
}

/**
 * Triggers a playful upward jump with squash/stretch feedback.
 */
function triggerJump() {
  if (state.isDragging) {
    return;
  }

  clearLandingSquash();
  state.vy = PHYSICS.jumpVelocity;
  state.isGrounded = false;

  // Carry a slight horizontal hop if currently walking.
  if (state.mode === 'walking' && !state.isWalkingPaused) {
    state.vx = state.facing * PHYSICS.walkSpeed * 1.15;
  }

  updateAnimationClasses();
}

function clearLandingSquash() {
  if (landingTimeoutId !== null) {
    clearTimeout(landingTimeoutId);
    landingTimeoutId = null;
  }
  petEl.classList.remove('is-landing');
}

function playLandingSquash() {
  clearLandingSquash();
  // Restart CSS keyframe cleanly if landing repeatedly.
  void petEl.offsetWidth;
  petEl.classList.add('is-landing');

  landingTimeoutId = setTimeout(() => {
    petEl.classList.remove('is-landing');
    landingTimeoutId = null;
  }, BEHAVIOR.landingSquashMs);
}

/**
 * Picks the next autonomous behavior (idle breathing vs. sideways walking).
 */
function chooseNextBehavior() {
  if (state.isWalkingPaused) {
    state.mode = 'idle';
    state.modeTimer = BEHAVIOR.maxIdleSeconds;
    return;
  }

  if (state.mode === 'idle') {
    state.mode = 'walking';
    state.modeTimer = randomRange(BEHAVIOR.minWalkSeconds, BEHAVIOR.maxWalkSeconds);

    // Bias walking direction away from nearby screen edges.
    const minX = getMinX();
    const maxX = getMaxX();
    const span = Math.max(1, maxX - minX);
    const normalizedX = (state.x - minX) / span;

    if (normalizedX < 0.2) {
      state.facing = 1;
    } else if (normalizedX > 0.8) {
      state.facing = -1;
    } else {
      state.facing = Math.random() < 0.5 ? -1 : 1;
    }
  } else {
    state.mode = 'idle';
    state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
  }
}

/**
 * Schedules organic random eye blinks (with an occasional double-blink).
 */
function scheduleNextBlink() {
  const delayMs = randomRange(BLINK.minIntervalMs, BLINK.maxIntervalMs);
  setTimeout(() => {
    performBlink(Math.random() < BLINK.doubleBlinkChance);
  }, delayMs);
}

function performBlink(shouldDoubleBlink) {
  petEl.classList.add('is-blinking');

  setTimeout(() => {
    petEl.classList.remove('is-blinking');

    if (shouldDoubleBlink) {
      setTimeout(() => {
        performBlink(false);
      }, BLINK.doubleBlinkGapMs);
    } else {
      scheduleNextBlink();
    }
  }, BLINK.durationMs);
}

/**
 * Updates CSS state classes based on current physics and interaction state.
 */
function updateAnimationClasses() {
  const isWalkingNow =
    state.isGrounded &&
    !state.isDragging &&
    !state.isWalkingPaused &&
    state.mode === 'walking';

  petEl.classList.toggle('is-dragging', state.isDragging);
  petEl.classList.toggle('is-jumping', !state.isGrounded && !state.isDragging);
  petEl.classList.toggle('is-walking', isWalkingNow);
}

/**
 * Steps physics simulation (gravity, walking, wall collision, floor landing).
 */
function updatePhysics(dt) {
  const minX = getMinX();
  const maxX = getMaxX();
  const groundY = getGroundY();

  if (state.isDragging) {
    // Smoothly relax body tilt toward zero when cursor holds still.
    state.dragTiltDeg *= Math.max(0, 1 - dt * 10);
    updateAnimationClasses();
    return;
  }

  if (state.isGrounded) {
    // Keep pet aligned to the floor in case the screen height changed.
    state.y = groundY;
    state.vy = 0;

    if (state.isWalkingPaused) {
      state.mode = 'idle';
      state.vx = 0;
    } else {
      state.modeTimer -= dt;
      if (state.modeTimer <= 0) {
        chooseNextBehavior();
      }

      if (state.mode === 'walking') {
        state.vx = state.facing * PHYSICS.walkSpeed;
        state.x += state.vx * dt;

        // Turn around smoothly at left/right screen edges.
        if (state.x <= minX) {
          state.x = minX;
          state.facing = 1;
        } else if (state.x >= maxX) {
          state.x = maxX;
          state.facing = -1;
        }
      } else {
        state.vx = 0;
      }
    }
  } else {
    // Airborne physics: integrate gravity and horizontal momentum.
    state.vy += PHYSICS.gravity * dt;
    state.x += state.vx * dt;
    state.y += state.vy * dt;

    // Gentle air resistance slows horizontal toss velocity naturally.
    state.vx *= Math.max(0, 1 - PHYSICS.airHorizontalFriction * dt);

    // Bounce cleanly off left and right screen boundaries.
    if (state.x <= minX) {
      state.x = minX;
      state.vx = Math.abs(state.vx) * PHYSICS.wallBounce;
      state.facing = 1;
    } else if (state.x >= maxX) {
      state.x = maxX;
      state.vx = -Math.abs(state.vx) * PHYSICS.wallBounce;
      state.facing = -1;
    }

    // Clamp top ceiling so tossing upward never loses the pet off-screen.
    if (state.y < 0) {
      state.y = 0;
      state.vy = Math.abs(state.vy) * 0.25;
    }

    // Detect floor landing.
    if (state.y >= groundY) {
      state.y = groundY;
      state.vy = 0;
      state.vx = 0;
      state.isGrounded = true;
      playLandingSquash();
    }
  }

  updateAnimationClasses();
  syncClickThrough();
}

/**
 * Applies GPU-accelerated transforms to the pet and its dynamic floor shadow.
 */
function render() {
  const groundY = getGroundY();
  const heightAboveGround = Math.max(0, groundY - state.y);

  // Subtle eye glance in movement direction while walking or tossing.
  let lookOffset = 0;
  if (state.isDragging) {
    lookOffset = clamp(state.dragVelocityX * 0.01, -3, 3);
  } else if (state.mode === 'walking' && !state.isWalkingPaused) {
    lookOffset = state.facing * 3;
  } else if (!state.isGrounded && Math.abs(state.vx) > 25) {
    lookOffset = Math.sign(state.vx) * 3;
  }

  petEl.style.transform = `translate3d(${state.x.toFixed(2)}px, ${state.y.toFixed(2)}px, 0)`;
  petEl.style.setProperty('--look-x', `${lookOffset.toFixed(2)}px`);
  petEl.style.setProperty('--drag-tilt', `${state.dragTiltDeg.toFixed(2)}deg`);

  // Scale and fade ground shadow proportionally with altitude.
  const altitudeRatio = clamp(heightAboveGround / 280, 0, 1);
  const shadowScale = 1 - altitudeRatio * 0.55;
  const shadowOpacity = 1 - altitudeRatio * 0.72;
  const shadowX = state.x + (PET_WIDTH - SHADOW_WIDTH) / 2;
  const shadowY = groundY + PET_HEIGHT - 4;

  shadowEl.style.transform = `translate3d(${shadowX.toFixed(2)}px, ${shadowY.toFixed(2)}px, 0) scale(${shadowScale.toFixed(3)})`;
  shadowEl.style.opacity = shadowOpacity.toFixed(3);
}

/**
 * Main animation loop driven by requestAnimationFrame.
 */
function animate(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;

  // Cap dt to prevent large physics jumps after window/system stalls.
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.maxDeltaSeconds);

  updatePhysics(dt);
  render();

  requestAnimationFrame(animate);
}

/**
 * Pointer interaction handlers (click-to-jump, drag-to-move, right-click menu)
 */
window.addEventListener('mousemove', (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;
  syncClickThrough();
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

petEl.addEventListener('pointerdown', (event) => {
  // Only handle left mouse button for click-jump and drag.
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
});

petEl.addEventListener('pointermove', (event) => {
  if (!state.pointerDown || event.pointerId !== state.activePointerId) {
    return;
  }

  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;

  const movedX = event.clientX - state.pointerStartX;
  const movedY = event.clientY - state.pointerStartY;
  const distance = Math.hypot(movedX, movedY);

  // Promote pointer press to drag once pointer moves past the click threshold.
  if (!state.isDragging && distance >= BEHAVIOR.dragThresholdPx) {
    state.isDragging = true;
    state.isGrounded = false;
    state.vx = 0;
    state.vy = 0;
    clearLandingSquash();
  }

  if (!state.isDragging) {
    return;
  }

  const now = performance.now();
  const dt = Math.max((now - state.lastDragTime) / 1000, 0.004);

  const nextX = clamp(event.clientX - state.grabOffsetX, getMinX(), getMaxX());
  const nextY = clamp(event.clientY - state.grabOffsetY, 0, getGroundY());

  // Compute exponentially smoothed pointer velocity for a gentle release toss.
  const instantVx = (event.clientX - state.lastDragX) / dt;
  const instantVy = (event.clientY - state.lastDragY) / dt;
  state.dragVelocityX = state.dragVelocityX * 0.65 + instantVx * 0.35;
  state.dragVelocityY = state.dragVelocityY * 0.65 + instantVy * 0.35;

  // Tilt the voxel body slightly based on horizontal drag speed.
  state.dragTiltDeg = clamp(state.dragVelocityX * 0.025, -18, 18);

  state.x = nextX;
  state.y = nextY;
  state.lastDragX = event.clientX;
  state.lastDragY = event.clientY;
  state.lastDragTime = now;

  updateAnimationClasses();
});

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
  state.dragTiltDeg = 0;

  if (wasDragging) {
    const groundY = getGroundY();
    if (state.y >= groundY - 1) {
      state.y = groundY;
      state.vx = 0;
      state.vy = 0;
      state.isGrounded = true;
      playLandingSquash();
    } else {
      // Release into gravity with clamped throw momentum.
      state.vx = clamp(state.dragVelocityX * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.vy = clamp(state.dragVelocityY * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.isGrounded = false;
    }
  } else {
    // Pointer barely moved: treat as a click and jump!
    triggerJump();
  }

  updateAnimationClasses();
  syncClickThrough();
}

petEl.addEventListener('pointerup', finishPointerInteraction);
petEl.addEventListener('pointercancel', finishPointerInteraction);

// Keyboard accessibility: Space or Enter triggers a jump when focused.
petEl.addEventListener('keydown', (event) => {
  if (event.code === 'Space' || event.code === 'Enter') {
    event.preventDefault();
    triggerJump();
  }
});

// Right-click opens native context menu with Jump, Pause/Resume, Reset, Quit.
petEl.addEventListener('contextmenu', (event) => {
  event.preventDefault();
  ipcRenderer.send('show-context-menu', {
    isWalkingPaused: state.isWalkingPaused,
  });
});

// Handle commands sent back from the main process context menu.
ipcRenderer.on('pet-action', (_event, action) => {
  if (action === 'jump') {
    triggerJump();
  } else if (action === 'toggle-walk') {
    state.isWalkingPaused = !state.isWalkingPaused;
    if (state.isWalkingPaused) {
      state.mode = 'idle';
      state.vx = 0;
    } else {
      state.modeTimer = 0.5;
    }
    updateAnimationClasses();
  } else if (action === 'reset') {
    resetPosition();
  }
});

// Keep pet clamped inside the viewport when display bounds change.
window.addEventListener('resize', () => {
  state.x = clamp(state.x, getMinX(), getMaxX());
  if (state.isGrounded) {
    state.y = getGroundY();
  } else {
    state.y = clamp(state.y, 0, getGroundY());
  }
});

// Bootstrap ClawPet
resetPosition();
render();
scheduleNextBlink();
requestAnimationFrame(animate);
