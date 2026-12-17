const { ipcRenderer } = require('electron');

// DOM and canvas references
const petEl = document.getElementById('pet');
const petCanvas = document.getElementById('pet-canvas');
const petCtx = petCanvas.getContext('2d');
const fxCanvas = document.getElementById('fx-canvas');
const fxCtx = fxCanvas.getContext('2d');

// Crisp pixel-art scale (1 logical pixel = 5 CSS pixels)
const PIXEL_SIZE = 5;

// Logical character grid (14x8) inside a larger sprite canvas (26x22)
// leaving room for the parachute above, boosters on the sides, and flames below.
const CHAR_GRID_W = 14;
const CHAR_GRID_H = 8;
const CANVAS_GRID_W = 26;
const CANVAS_GRID_H = 22;
const CHAR_ORIGIN_X = 6;
const CHAR_ORIGIN_Y = 12;

const PET_WIDTH = CHAR_GRID_W * PIXEL_SIZE; // 70px
const PET_HEIGHT = CHAR_GRID_H * PIXEL_SIZE; // 40px
const FLOOR_PADDING = 6;
const EDGE_PADDING = 18;
const HIT_PADDING = 6;

// Flat minimalist pixel-art palette matching the reference aesthetic
const PALETTE = {
  body: '#D97757',
  bodyShade: '#C26243',
  eye: '#181514',
  canopyOrange: '#D97757',
  canopyWhite: '#F4EFEA',
  canopyTrim: '#B55A3C',
  cord: '#CFC9C2',
  boosterLight: '#C5C9CF',
  boosterMain: '#989DA4',
  boosterDark: '#6B7077',
  flameOuter: '#F58529',
  flameInner: '#FFE169',
  smokeLight: '#ECE8E4',
  smokeMid: '#BAB5AF',
  smokeDark: '#86817C',
};

// Physics and behavior tuning constants
const PHYSICS = {
  gravity: 1680,
  jumpVelocity: -540,
  parachuteLaunchVelocity: -640,
  parachuteMaxFallSpeed: 105,
  parachuteSwayAmplitude: 42,
  parachuteSwayFrequency: 3.1,
  parachuteDeployHeight: 110,
  walkSpeed: 76,
  dashSpeed: 420,
  wallBounce: 0.45,
  airHorizontalFriction: 2.0,
  maxThrowSpeed: 700,
  maxDeltaSeconds: 0.05,
};

const BEHAVIOR = {
  minIdleSeconds: 1.5,
  maxIdleSeconds: 4.0,
  minWalkSeconds: 1.8,
  maxWalkSeconds: 4.6,
  minCrouchSeconds: 1.8,
  maxCrouchSeconds: 3.4,
  minDashSeconds: 0.65,
  maxDashSeconds: 1.25,
  crouchChance: 0.16,
  dashChance: 0.2,
  parachuteFoldSeconds: 0.28,
  cheerSeconds: 0.24,
  dragThresholdPx: 6,
  doubleClickWindowMs: 320,
};

const BLINK = {
  minIntervalMs: 2200,
  maxIntervalMs: 5400,
  durationMs: 120,
  doubleBlinkChance: 0.18,
  doubleBlinkGapMs: 130,
};

// Runtime simulation state
const state = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  facing: 1, // -1 = left, 1 = right
  mode: 'idle', // 'idle' | 'walking' | 'crouching' | 'dashing'
  modeTimer: 2.0,
  isGrounded: true,
  isWalkingPaused: false,

  // Animation timers and flags
  animTime: 0,
  isBlinking: false,
  isParachuting: false,
  pendingParachute: false,
  parachuteTime: 0,
  parachuteFoldTimer: 0,
  cheerTimer: 0,
  smokeSpawnAccumulator: 0,
  lastClickTime: 0,

  // Pointer / drag state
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

  // Click-through synchronization state
  isIgnoringMouse: true,
};

const pointer = {
  x: -9999,
  y: -9999,
  active: false,
};

// Active pixel-art smoke/dust particles rendered on fxCanvas
const particles = [];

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
 * Initializes sprite and effects canvases with crisp pixel dimensions.
 */
function setupCanvases() {
  petEl.style.width = `${PET_WIDTH}px`;
  petEl.style.height = `${PET_HEIGHT}px`;

  petCanvas.width = CANVAS_GRID_W * PIXEL_SIZE;
  petCanvas.height = CANVAS_GRID_H * PIXEL_SIZE;
  petCanvas.style.width = `${CANVAS_GRID_W * PIXEL_SIZE}px`;
  petCanvas.style.height = `${CANVAS_GRID_H * PIXEL_SIZE}px`;
  petCanvas.style.left = `${-CHAR_ORIGIN_X * PIXEL_SIZE}px`;
  petCanvas.style.top = `${-CHAR_ORIGIN_Y * PIXEL_SIZE}px`;
  petCtx.imageSmoothingEnabled = false;

  resizeFxCanvas();
}

function resizeFxCanvas() {
  fxCanvas.width = window.innerWidth;
  fxCanvas.height = window.innerHeight;
  fxCtx.imageSmoothingEnabled = false;
}

/**
 * Updates Electron OS-level click-through only when the hover state changes.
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
 * Hit-tests strictly against the mascot's body bounds (ignoring empty space
 * around the parachute so the desktop remains clickable).
 */
function isPointOverPet(clientX, clientY) {
  return (
    clientX >= state.x - HIT_PADDING &&
    clientX <= state.x + PET_WIDTH + HIT_PADDING &&
    clientY >= state.y - HIT_PADDING &&
    clientY <= state.y + PET_HEIGHT + HIT_PADDING
  );
}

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
 * Spawns crisp square pixel dust/smoke particles on the fullscreen FX layer.
 */
function spawnParticle(x, y, vx, vy, sizeUnits, lifeSeconds, color) {
  particles.push({
    x,
    y,
    vx,
    vy,
    size: sizeUnits * PIXEL_SIZE,
    life: lifeSeconds,
    maxLife: lifeSeconds,
    color,
  });
}

function spawnDustBurst(centerX, bottomY, count = 4) {
  const colors = [PALETTE.smokeLight, PALETTE.smokeMid];
  for (let i = 0; i < count; i += 1) {
    const dir = i % 2 === 0 ? -1 : 1;
    spawnParticle(
      centerX + randomRange(-16, 16),
      bottomY - randomRange(2, 6),
      dir * randomRange(20, 65),
      -randomRange(10, 35),
      Math.random() < 0.5 ? 1 : 1.5,
      randomRange(0.22, 0.4),
      colors[i % colors.length]
    );
  }
}

function spawnDashSmoke() {
  const trailX = state.facing > 0 ? state.x - 4 : state.x + PET_WIDTH + 4;
  const baseY = state.y + PET_HEIGHT - PIXEL_SIZE * 1.5;
  const colors = [PALETTE.smokeLight, PALETTE.smokeMid, PALETTE.smokeDark];

  for (let i = 0; i < 2; i += 1) {
    spawnParticle(
      trailX + randomRange(-6, 6),
      baseY + randomRange(-8, 4),
      -state.facing * randomRange(35, 90),
      randomRange(-18, 12),
      Math.random() < 0.6 ? 1 : 2,
      randomRange(0.28, 0.52),
      colors[Math.floor(Math.random() * colors.length)]
    );
  }
}

/**
 * Resets ClawPet to a comfortable resting position on the bottom right.
 */
function resetPosition() {
  state.x = clamp(window.innerWidth * 0.74, getMinX(), getMaxX());
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.facing = 1;
  state.mode = 'idle';
  state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
  state.isGrounded = true;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
  state.cheerTimer = 0;
}

/**
 * Triggers a cheerful click jump with raised arms.
 */
function triggerJump() {
  if (state.isDragging) {
    return;
  }

  state.mode = 'idle';
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
  state.cheerTimer = BEHAVIOR.cheerSeconds;
  state.vy = PHYSICS.jumpVelocity;
  state.isGrounded = false;

  spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 4);
}

/**
 * Launches ClawPet high into the air and deploys the striped pixel parachute.
 */
function triggerParachuteDrop(fromCurrentPosition = false) {
  if (state.isDragging) {
    return;
  }

  state.mode = 'idle';
  state.parachuteFoldTimer = 0;
  state.isGrounded = false;
  state.vx = 0;

  if (fromCurrentPosition) {
    state.isParachuting = true;
    state.parachuteTime = 0;
    state.vy = Math.min(state.vy, PHYSICS.parachuteMaxFallSpeed * 0.5);
  } else {
    // Launch upward first; parachute pops open near the apex of the jump.
    state.isParachuting = false;
    state.vy = PHYSICS.parachuteLaunchVelocity;
    state.pendingParachute = true;
    spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 5);
  }
}

/**
 * Triggers a high-speed horizontal jetpack dash with pixel smoke trail.
 */
function triggerRocketDash(forcedDirection = null) {
  if (state.isDragging) {
    return;
  }

  const minX = getMinX();
  const maxX = getMaxX();
  const normalizedX = (state.x - minX) / Math.max(1, maxX - minX);

  if (forcedDirection === -1 || forcedDirection === 1) {
    state.facing = forcedDirection;
  } else if (normalizedX < 0.35) {
    state.facing = 1;
  } else if (normalizedX > 0.65) {
    state.facing = -1;
  } else {
    state.facing = Math.random() < 0.5 ? -1 : 1;
  }

  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isGrounded = true;
  state.y = getGroundY();
  state.vy = 0;
  state.mode = 'dashing';
  state.modeTimer = randomRange(BEHAVIOR.minDashSeconds, BEHAVIOR.maxDashSeconds);
  state.smokeSpawnAccumulator = 0;
}

/**
 * Autonomous state machine: alternates idle, walking, occasional crouch, and dash.
 */
function chooseNextBehavior() {
  if (state.isWalkingPaused) {
    state.mode = 'idle';
    state.modeTimer = BEHAVIOR.maxIdleSeconds;
    return;
  }

  if (state.mode === 'idle') {
    const roll = Math.random();
    if (roll < BEHAVIOR.crouchChance) {
      state.mode = 'crouching';
      state.modeTimer = randomRange(BEHAVIOR.minCrouchSeconds, BEHAVIOR.maxCrouchSeconds);
      return;
    }

    if (roll < BEHAVIOR.crouchChance + BEHAVIOR.dashChance) {
      triggerRocketDash();
      return;
    }

    state.mode = 'walking';
    state.modeTimer = randomRange(BEHAVIOR.minWalkSeconds, BEHAVIOR.maxWalkSeconds);

    // Bias walking away from screen edges.
    const minX = getMinX();
    const maxX = getMaxX();
    const normalizedX = (state.x - minX) / Math.max(1, maxX - minX);
    if (normalizedX < 0.2) {
      state.facing = 1;
    } else if (normalizedX > 0.8) {
      state.facing = -1;
    } else {
      state.facing = Math.random() < 0.5 ? -1 : 1;
    }
  } else {
    // Return to calm idle breathing after walking, crouching, or dashing.
    const wasDashing = state.mode === 'dashing';
    state.mode = 'idle';
    state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
    if (wasDashing) {
      state.cheerTimer = 0.2;
    }
  }
}

/**
 * Random eye blinking scheduler with occasional quick double-blink.
 */
function scheduleNextBlink() {
  const delayMs = randomRange(BLINK.minIntervalMs, BLINK.maxIntervalMs);
  setTimeout(() => {
    performBlink(Math.random() < BLINK.doubleBlinkChance);
  }, delayMs);
}

function performBlink(shouldDoubleBlink) {
  state.isBlinking = true;
  setTimeout(() => {
    state.isBlinking = false;
    if (shouldDoubleBlink) {
      setTimeout(() => performBlink(false), BLINK.doubleBlinkGapMs);
    } else {
      scheduleNextBlink();
    }
  }, BLINK.durationMs);
}

/**
 * Updates physics simulation, autonomous AI, and particle decay.
 */
function updatePhysics(dt) {
  state.animTime += dt;

  if (state.cheerTimer > 0) {
    state.cheerTimer = Math.max(0, state.cheerTimer - dt);
  }
  if (state.parachuteFoldTimer > 0) {
    state.parachuteFoldTimer = Math.max(0, state.parachuteFoldTimer - dt);
  }

  updateParticles(dt);

  const minX = getMinX();
  const maxX = getMaxX();
  const groundY = getGroundY();

  if (state.isDragging) {
    return;
  }

  if (state.isGrounded) {
    state.y = groundY;
    state.vy = 0;

    if (state.isWalkingPaused && state.mode !== 'dashing') {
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

        if (state.x <= minX) {
          state.x = minX;
          state.facing = 1;
        } else if (state.x >= maxX) {
          state.x = maxX;
          state.facing = -1;
        }
      } else if (state.mode === 'dashing') {
        state.vx = state.facing * PHYSICS.dashSpeed;
        state.x += state.vx * dt;

        // Emit crisp pixel smoke trail behind the boosters.
        state.smokeSpawnAccumulator += dt;
        while (state.smokeSpawnAccumulator >= 0.028) {
          state.smokeSpawnAccumulator -= 0.028;
          spawnDashSmoke();
        }

        // Stop dash neatly at screen borders.
        if (state.x <= minX) {
          state.x = minX;
          state.facing = 1;
          state.mode = 'idle';
          state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
          state.cheerTimer = 0.22;
        } else if (state.x >= maxX) {
          state.x = maxX;
          state.facing = -1;
          state.mode = 'idle';
          state.modeTimer = randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
          state.cheerTimer = 0.22;
        }
      } else {
        state.vx = 0;
      }
    }
  } else {
    // Deploy pending parachute once upward jump reaches its apex.
    if (state.pendingParachute && state.vy >= -20) {
      state.pendingParachute = false;
      state.isParachuting = true;
      state.parachuteTime = 0;
    }

    if (state.isParachuting) {
      // Gentle parachute descent with smooth pendulum sway.
      state.parachuteTime += dt;
      state.vy = Math.min(state.vy + PHYSICS.gravity * 0.22 * dt, PHYSICS.parachuteMaxFallSpeed);
      const swayVx =
        Math.cos(state.parachuteTime * PHYSICS.parachuteSwayFrequency) *
        PHYSICS.parachuteSwayAmplitude;

      state.x = clamp(state.x + (state.vx + swayVx) * dt, minX, maxX);
      state.vx *= Math.max(0, 1 - dt * 3.5);
      state.y += state.vy * dt;
    } else {
      // Standard airborne ballistic motion.
      state.vy += PHYSICS.gravity * dt;
      state.x += state.vx * dt;
      state.y += state.vy * dt;
      state.vx *= Math.max(0, 1 - PHYSICS.airHorizontalFriction * dt);

      // Bounce off screen edges.
      if (state.x <= minX) {
        state.x = minX;
        state.vx = Math.abs(state.vx) * PHYSICS.wallBounce;
        state.facing = 1;
      } else if (state.x >= maxX) {
        state.x = maxX;
        state.vx = -Math.abs(state.vx) * PHYSICS.wallBounce;
        state.facing = -1;
      }

      // Prevent flying above top edge.
      if (state.y < 12) {
        state.y = 12;
        state.vy = Math.abs(state.vy) * 0.2;
      }
    }

    // Floor landing detection.
    if (state.y >= groundY) {
      const landedFromParachute = state.isParachuting;
      state.y = groundY;
      state.vy = 0;
      state.vx = 0;
      state.isGrounded = true;
      state.isParachuting = false;
      state.pendingParachute = false;

      if (landedFromParachute) {
        state.parachuteFoldTimer = BEHAVIOR.parachuteFoldSeconds;
      } else {
        spawnDustBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT, 4);
      }
    }
  }

  syncClickThrough();
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.max(0, 1 - dt * 2.5);
  }
}

/**
 * Pixel-art drawing helpers (coordinates in logical character grid units).
 */
function fillPx(gx, gy, gw, gh, color) {
  petCtx.fillStyle = color;
  petCtx.fillRect(
    Math.round((CHAR_ORIGIN_X + gx) * PIXEL_SIZE),
    Math.round((CHAR_ORIGIN_Y + gy) * PIXEL_SIZE),
    Math.round(gw * PIXEL_SIZE),
    Math.round(gh * PIXEL_SIZE)
  );
}

/**
 * Draws the striped orange-and-white dome parachute and suspension cords.
 */
function drawParachuteCanopy(swayOffsetPx) {
  // Canopy horizontal rows: [y, startX, endX] forming a crisp pixel dome
  const domeRows = [
    [-11, 3, 10],
    [-10, 1, 12],
    [-9, 0, 13],
    [-8, -1, 14],
    [-7, -2, 15],
    [-6, -2, 15],
  ];

  // Symmetric 7-stripe pattern (alternating orange and white panels)
  const getStripeColor = (x) => {
    if (x <= 0) return PALETTE.canopyOrange;
    if (x <= 2) return PALETTE.canopyWhite;
    if (x <= 5) return PALETTE.canopyOrange;
    if (x <= 7) return PALETTE.canopyWhite;
    if (x <= 10) return PALETTE.canopyOrange;
    if (x <= 12) return PALETTE.canopyWhite;
    return PALETTE.canopyOrange;
  };

  // Draw diagonal pixel suspension cords first (behind canopy rim)
  const cordSteps = [
    [-1, -5],
    [0, -4],
    [0, -3],
    [1, -2],
    [1, -1],
    [4, -5],
    [3, -4],
    [3, -3],
    [2, -2],
    [2, -1],
    [9, -5],
    [10, -4],
    [10, -3],
    [11, -2],
    [11, -1],
    [14, -5],
    [13, -4],
    [13, -3],
    [12, -2],
    [12, -1],
  ];

  for (const [cx, cy] of cordSteps) {
    fillPx(cx + swayOffsetPx, cy, 1, 1, PALETTE.cord);
  }

  // Draw striped dome canopy
  for (const [ry, startX, endX] of domeRows) {
    for (let x = startX; x <= endX; x += 1) {
      const color =
        ry === -6 && (x === -2 || x === 15) ? PALETTE.canopyTrim : getStripeColor(x);
      fillPx(x + swayOffsetPx, ry, 1, 1, color);
    }
  }
}

/**
 * Draws the collapsing parachute briefly resting on ClawPet's head upon landing.
 */
function drawCollapsedParachute() {
  const progress = 1 - state.parachuteFoldTimer / BEHAVIOR.parachuteFoldSeconds;
  const yOffset = progress > 0.5 ? 1 : 0;

  const rows = [
    [-3 + yOffset, 2, 11],
    [-2 + yOffset, 0, 13],
    [-1 + yOffset, -1, 14],
  ];

  for (const [ry, startX, endX] of rows) {
    if (ry > 0) continue;
    for (let x = startX; x <= endX; x += 1) {
      const isWhite = (x >= 1 && x <= 2) || (x >= 6 && x <= 7) || (x >= 11 && x <= 12);
      fillPx(x, ry, 1, 1, isWhite ? PALETTE.canopyWhite : PALETTE.canopyOrange);
    }
  }
}

/**
 * Draws side silver rocket boosters and flickering flames during a dash.
 */
function drawRocketBoosters() {
  const flameFrame = Math.floor(state.animTime * 22) % 2;

  // Left and right metallic side boosters
  fillPx(0, 1, 2, 5, PALETTE.boosterMain);
  fillPx(0, 1, 1, 5, PALETTE.boosterDark);
  fillPx(1, 1, 1, 1, PALETTE.boosterLight);

  fillPx(12, 1, 2, 5, PALETTE.boosterMain);
  fillPx(13, 1, 1, 5, PALETTE.boosterDark);
  fillPx(12, 1, 1, 1, PALETTE.boosterLight);

  // Flickering rocket flames underneath both boosters
  const outerH = flameFrame === 0 ? 3 : 2;
  const innerH = flameFrame === 0 ? 2 : 1;

  fillPx(0, 6, 2, outerH, PALETTE.flameOuter);
  fillPx(1, 6, 1, innerH, PALETTE.flameInner);

  fillPx(12, 6, 2, outerH, PALETTE.flameOuter);
  fillPx(12, 6, 1, innerH, PALETTE.flameInner);
}

/**
 * Draws ClawPet's current pixel-art frame onto petCanvas.
 */
function renderPetSprite() {
  petCtx.clearRect(0, 0, petCanvas.width, petCanvas.height);

  const isWalking = state.isGrounded && !state.isDragging && state.mode === 'walking';
  const isDashing = state.isGrounded && !state.isDragging && state.mode === 'dashing';
  const isCrouching = state.isGrounded && !state.isDragging && state.mode === 'crouching';
  const isAirborne = !state.isGrounded && !state.isDragging;
  const isArmsUp = state.isDragging || state.isParachuting || isAirborne || state.cheerTimer > 0;

  // Gentle 1-pixel breathing pulse when standing idle
  const isIdle = state.isGrounded && !state.isDragging && state.mode === 'idle';
  const breatheDip = isIdle && Math.sin(state.animTime * 2.5) > 0.55 ? 1 : 0;

  // Subtle horizontal eye look offset (-1, 0, or +1 logical pixel)
  let lookX = 0;
  if (isWalking || isDashing) {
    lookX = state.facing;
  } else if (state.isDragging && Math.abs(state.dragVelocityX) > 40) {
    lookX = Math.sign(state.dragVelocityX);
  }

  // Hover lift during rocket dash
  const dashLiftY = isDashing ? -1 : 0;

  // 1. Parachute canopy (drawn behind/above character)
  if (state.isParachuting) {
    const canopySway = Math.round(
      Math.sin(state.parachuteTime * PHYSICS.parachuteSwayFrequency) * 0.8
    );
    drawParachuteCanopy(canopySway);
  }

  // 2. Character silhouette by pose
  if (isCrouching) {
    // Low crouched resting pose (00:08 - 00:10)
    fillPx(2, 3, 10, 5, PALETTE.body);
    fillPx(0, 5, 2, 2, PALETTE.body);
    fillPx(12, 5, 2, 2, PALETTE.body);

    // Relaxed squinting eyes
    fillPx(4, 5, 2, 1, PALETTE.eye);
    fillPx(8, 5, 2, 1, PALETTE.eye);

    // Tiny animated puff/curve beside crouched body
    const puffShift = Math.floor(state.animTime * 2.5) % 2;
    fillPx(-2, 6 - puffShift, 1, 1, PALETTE.smokeLight);
    fillPx(-1, 7, 2, 1, PALETTE.smokeLight);
  } else {
    // Body rectangle (10x6 normal, or 10x5 on gentle exhale dip)
    const bodyY = breatheDip + dashLiftY;
    const bodyH = 6 - breatheDip;
    fillPx(2, bodyY, 10, bodyH, PALETTE.body);

    // Side boosters OR pixel arms
    if (isDashing) {
      drawRocketBoosters();
    } else if (isArmsUp) {
      // Raised corner arms pose (00:06, 00:15, 00:19)
      fillPx(0, -1 + dashLiftY, 2, 2, PALETTE.body);
      fillPx(1, 1 + dashLiftY, 1, 1, PALETTE.body);
      fillPx(12, -1 + dashLiftY, 2, 2, PALETTE.body);
      fillPx(12, 1 + dashLiftY, 1, 1, PALETTE.body);
    } else if (isWalking) {
      // Subtle alternating arm bob while walking
      const stepFrame = Math.floor(state.animTime * 7.5) % 2;
      fillPx(0, 2 + stepFrame, 2, 2, PALETTE.body);
      fillPx(12, 3 - stepFrame, 2, 2, PALETTE.body);
    } else {
      // Classic horizontal lateral arms
      const armY = 2 + breatheDip;
      fillPx(0, armY, 2, 2, PALETTE.body);
      fillPx(12, armY, 2, 2, PALETTE.body);
    }

    // Four short bottom legs
    const legXs = [3, 5, 8, 10];
    if (isDashing) {
      // Legs tucked slightly while hovering with rocket boosters
      for (const lx of legXs) {
        fillPx(lx, 5, 1, 1, PALETTE.body);
      }
    } else if (isWalking) {
      // Alternating 2-beat crisp pixel gait
      const stepFrame = Math.floor(state.animTime * 7.5) % 2;
      legXs.forEach((lx, index) => {
        const isLifted = (index + stepFrame) % 2 === 0;
        fillPx(lx, 6, 1, isLifted ? 1 : 2, PALETTE.body);
      });
    } else if (state.isDragging) {
      // Playful dangling pixel leg wiggle while held
      const wiggleFrame = Math.floor(state.animTime * 10) % 2;
      legXs.forEach((lx, index) => {
        const offset = (index + wiggleFrame) % 2 === 0 ? 0 : 1;
        fillPx(lx, 6, 1, 2 - offset, PALETTE.body);
      });
    } else {
      for (const lx of legXs) {
        fillPx(lx, 6 + dashLiftY, 1, 2, PALETTE.body);
      }
    }

    // Eyes: happy ^ ^ when parachuting, blinked slit, or classic 1x2 dark eyes
    const eyeBaseY = 2 + breatheDip + dashLiftY;
    if (state.isParachuting) {
      // Happy ^ ^ pixel eyes (00:04, 00:21)
      fillPx(3, eyeBaseY + 1, 1, 1, PALETTE.eye);
      fillPx(4, eyeBaseY, 1, 1, PALETTE.eye);
      fillPx(5, eyeBaseY + 1, 1, 1, PALETTE.eye);

      fillPx(8, eyeBaseY + 1, 1, 1, PALETTE.eye);
      fillPx(9, eyeBaseY, 1, 1, PALETTE.eye);
      fillPx(10, eyeBaseY + 1, 1, 1, PALETTE.eye);
    } else if (state.isBlinking && !isDashing) {
      // Crisp 1-pixel blink
      fillPx(4 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
      fillPx(9 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
    } else {
      fillPx(4 + lookX, eyeBaseY, 1, 2, PALETTE.eye);
      fillPx(9 + lookX, eyeBaseY, 1, 2, PALETTE.eye);
    }
  }

  // 3. Collapsed parachute overlay on top of head right after landing (00:05, 00:22)
  if (state.parachuteFoldTimer > 0) {
    drawCollapsedParachute();
  }
}

/**
 * Renders active pixel smoke and dust particles on the fullscreen FX layer.
 */
function renderParticles() {
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);

  for (const p of particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    const stepSize = Math.max(PIXEL_SIZE, Math.round((p.size * (0.4 + 0.6 * alpha)) / PIXEL_SIZE) * PIXEL_SIZE);

    fxCtx.globalAlpha = alpha;
    fxCtx.fillStyle = p.color;
    fxCtx.fillRect(
      Math.round(p.x / PIXEL_SIZE) * PIXEL_SIZE,
      Math.round(p.y / PIXEL_SIZE) * PIXEL_SIZE,
      stepSize,
      stepSize
    );
  }
  fxCtx.globalAlpha = 1;
}

/**
 * Positions the pet container and redraws pixel sprites and particles.
 */
function render() {
  petEl.classList.toggle('is-dragging', state.isDragging);
  petEl.style.transform = `translate3d(${Math.round(state.x)}px, ${Math.round(state.y)}px, 0)`;

  renderPetSprite();
  renderParticles();
}

/**
 * Main requestAnimationFrame loop.
 */
function animate(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dt = Math.min(Math.max(rawDt, 0), PHYSICS.maxDeltaSeconds);

  updatePhysics(dt);
  render();

  requestAnimationFrame(animate);
}

/**
 * Pointer and keyboard interaction handlers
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

  const distance = Math.hypot(
    event.clientX - state.pointerStartX,
    event.clientY - state.pointerStartY
  );

  if (!state.isDragging && distance >= BEHAVIOR.dragThresholdPx) {
    state.isDragging = true;
    state.isGrounded = false;
    state.isParachuting = false;
    state.pendingParachute = false;
    state.parachuteFoldTimer = 0;
    state.mode = 'idle';
    state.vx = 0;
    state.vy = 0;
  }

  if (!state.isDragging) {
    return;
  }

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

  if (wasDragging) {
    const groundY = getGroundY();
    const heightAboveGround = groundY - state.y;

    if (heightAboveGround <= 2) {
      state.y = groundY;
      state.vx = 0;
      state.vy = 0;
      state.isGrounded = true;
      spawnDustBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT, 3);
    } else if (heightAboveGround >= PHYSICS.parachuteDeployHeight && Math.abs(state.dragVelocityX) < 520) {
      // Dropping ClawPet from high up automatically opens the parachute!
      state.vx = clamp(state.dragVelocityX * 0.2, -160, 160);
      state.vy = 20;
      state.isGrounded = false;
      triggerParachuteDrop(true);
    } else {
      // Short drop or brisk toss falls with gravity and bounce.
      state.vx = clamp(state.dragVelocityX * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.vy = clamp(state.dragVelocityY * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.isGrounded = false;
    }
  } else {
    // Click behavior: single click jumps; rapid double-click triggers parachute jump!
    const now = performance.now();
    const isDoubleClick = now - state.lastClickTime <= BEHAVIOR.doubleClickWindowMs;
    state.lastClickTime = now;

    if (isDoubleClick || (!state.isGrounded && !state.isParachuting)) {
      triggerParachuteDrop(false);
    } else {
      triggerJump();
    }
  }

  syncClickThrough();
}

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
  ipcRenderer.send('show-context-menu', {
    isWalkingPaused: state.isWalkingPaused,
  });
});

ipcRenderer.on('pet-action', (_event, action) => {
  if (action === 'jump') {
    triggerJump();
  } else if (action === 'parachute') {
    triggerParachuteDrop(false);
  } else if (action === 'dash') {
    triggerRocketDash();
  } else if (action === 'toggle-walk') {
    state.isWalkingPaused = !state.isWalkingPaused;
    if (state.isWalkingPaused) {
      state.mode = 'idle';
      state.vx = 0;
    } else {
      state.modeTimer = 0.5;
    }
  } else if (action === 'reset') {
    resetPosition();
  }
});

window.addEventListener('resize', () => {
  resizeFxCanvas();
  state.x = clamp(state.x, getMinX(), getMaxX());
  if (state.isGrounded) {
    state.y = getGroundY();
  } else {
    state.y = clamp(state.y, 16, getGroundY());
  }
});

// Bootstrap ClawPet
setupCanvases();
resetPosition();
render();
scheduleNextBlink();
requestAnimationFrame(animate);
