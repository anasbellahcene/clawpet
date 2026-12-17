const { ipcRenderer } = require('electron');

// DOM and canvas references
const petEl = document.getElementById('pet');
const petCanvas = document.getElementById('pet-canvas');
const petCtx = petCanvas.getContext('2d');
const fxCanvas = document.getElementById('fx-canvas');
const fxCtx = fxCanvas.getContext('2d');

// Crisp pixel-art scale (1 logical pixel = 5 CSS pixels)
const PIXEL_SIZE = 5;

// Logical character grid (14x8) inside an expanded sprite canvas (28x26)
// leaving generous room for parachute, sunglasses drop, boosters, and flames.
const CHAR_GRID_W = 14;
const CHAR_GRID_H = 8;
const CANVAS_GRID_W = 28;
const CANVAS_GRID_H = 26;
const CHAR_ORIGIN_X = 7;
const CHAR_ORIGIN_Y = 15;

const PET_WIDTH = CHAR_GRID_W * PIXEL_SIZE; // 70px
const PET_HEIGHT = CHAR_GRID_H * PIXEL_SIZE; // 40px
const FLOOR_PADDING = 6;
const EDGE_PADDING = 18;
const HIT_PADDING = 6;

// Cohesive flat pixel-art palette matching the reference aesthetic
const PALETTE = {
  body: '#D97757',
  bodyLight: '#E58B6D',
  bodyShade: '#BE5E3F',
  blush: '#FF94A1',
  eye: '#181514',
  glassesFrame: '#161414',
  glassesLens: '#232022',
  glassesGlint: '#FFFFFF',
  canopyOrange: '#D97757',
  canopyWhite: '#F6F2EE',
  canopyTrim: '#B3573A',
  cord: '#CFC9C2',
  boosterLight: '#D5D9DF',
  boosterMain: '#989DA4',
  boosterDark: '#646970',
  flameOuter: '#F58529',
  flameInner: '#FFE169',
  flameCore: '#FFF8D6',
  smokeLight: '#EFECE8',
  smokeMid: '#BCB7B1',
  smokeDark: '#87827D',
  heart: '#FF6B81',
  note: '#FFD166',
  sparkle: '#FFE885',
  zzz: '#E8E3DD',
  bang: '#FFE169',
};

// Crisp pixel-art bitmaps for floating FX particles (drawn at 0.6x-1x pixel scale)
const GLYPHS = {
  heart: [
    '.X.X.',
    'XXXXX',
    'XXXXX',
    '.XXX.',
    '..X..',
  ],
  note: [
    '..XXX',
    '..X..',
    '..X..',
    'XXX..',
    'XXX..',
  ],
  zzz: [
    'XXXX',
    '..X.',
    '.X..',
    'XXXX',
  ],
  sparkle: [
    '.X.',
    'XXX',
    '.X.',
  ],
  bang: [
    'X',
    'X',
    'X',
    '.',
    'X',
  ],
};

// Physics and timing configuration
const PHYSICS = {
  gravity: 1700,
  jumpVelocity: -545,
  flipJumpVelocity: -610,
  parachuteLaunchVelocity: -660,
  parachuteMaxFallSpeed: 98,
  parachuteSwayAmplitude: 46,
  parachuteSwayFrequency: 2.9,
  parachuteDeployHeight: 110,
  walkSpeed: 78,
  dashSpeed: 455,
  wallBounce: 0.45,
  airHorizontalFriction: 2.0,
  maxThrowSpeed: 720,
  maxDeltaSeconds: 0.05,
};

const BEHAVIOR = {
  minIdleSeconds: 1.6,
  maxIdleSeconds: 3.8,
  minWalkSeconds: 1.8,
  maxWalkSeconds: 4.4,
  minSleepSeconds: 4.0,
  maxSleepSeconds: 7.0,
  minDanceSeconds: 2.6,
  maxDanceSeconds: 4.0,
  sunglassesSeconds: 3.8,
  pettedSeconds: 1.6,
  dashChargeSeconds: 0.22,
  dashMinSeconds: 0.65,
  dashMaxSeconds: 1.15,
  dashSkidSeconds: 0.24,
  parachuteOpenSeconds: 0.22,
  parachuteFoldSeconds: 0.36,
  landingSquashSeconds: 0.14,
  cheerSeconds: 0.26,
  dragThresholdPx: 6,
  doubleClickWindowMs: 320,
};

const BLINK = {
  minIntervalMs: 2100,
  maxIntervalMs: 5200,
  durationMs: 115,
  doubleBlinkChance: 0.2,
  doubleBlinkGapMs: 125,
};

// Pet simulation state
const state = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  facing: 1, // -1 = left, 1 = right

  // High-level autonomous/interactive mode:
  // 'idle' | 'walking' | 'sleeping' | 'dancing' | 'sunglasses' | 'petted' | 'dash-charge' | 'dashing' | 'dash-skid'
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
};

const pointer = {
  x: -9999,
  y: -9999,
  active: false,
};

// Active pixel particles drawn on the fullscreen fxCanvas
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
 * Configures sprite and FX canvases for razor-sharp pixel-art rendering.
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
  petCanvas.style.transformOrigin = `${(CHAR_ORIGIN_X + CHAR_GRID_W / 2) * PIXEL_SIZE}px ${(CHAR_ORIGIN_Y + CHAR_GRID_H / 2) * PIXEL_SIZE}px`;
  petCtx.imageSmoothingEnabled = false;

  resizeFxCanvas();
}

function resizeFxCanvas() {
  fxCanvas.width = window.innerWidth;
  fxCanvas.height = window.innerHeight;
  fxCtx.imageSmoothingEnabled = false;
}

/**
 * Toggles Electron click-through only when the state changes.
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
 * Hit-tests strictly against the mascot's body bounds so empty space around
 * the parachute or FX remains click-through on Windows.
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
 * Particle spawners (pixel dust, rocket smoke, hearts, notes, Zzz, sparkles, !)
 */
function spawnSquareParticle(x, y, vx, vy, sizeUnits, lifeSeconds, color) {
  particles.push({
    kind: 'square',
    x,
    y,
    vx,
    vy,
    size: sizeUnits * PIXEL_SIZE,
    life: lifeSeconds,
    maxLife: lifeSeconds,
    color,
    sway: 0,
    age: 0,
  });
}

function spawnGlyphParticle(glyphName, x, y, vx, vy, pixelScale, lifeSeconds, color, sway = 0) {
  particles.push({
    kind: 'glyph',
    glyph: GLYPHS[glyphName],
    x,
    y,
    vx,
    vy,
    pixelScale,
    life: lifeSeconds,
    maxLife: lifeSeconds,
    color,
    sway,
    age: 0,
  });
}

function spawnDustBurst(centerX, bottomY, count = 4) {
  const colors = [PALETTE.smokeLight, PALETTE.smokeMid];
  for (let i = 0; i < count; i += 1) {
    const dir = i % 2 === 0 ? -1 : 1;
    spawnSquareParticle(
      centerX + randomRange(-18, 18),
      bottomY - randomRange(2, 6),
      dir * randomRange(22, 72),
      -randomRange(10, 38),
      Math.random() < 0.55 ? 1 : 1.5,
      randomRange(0.22, 0.42),
      colors[i % colors.length]
    );
  }
}

function spawnSparkleBurst(centerX, centerY, count = 4) {
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + randomRange(-0.3, 0.3);
    const speed = randomRange(35, 75);
    spawnGlyphParticle(
      'sparkle',
      centerX,
      centerY,
      Math.cos(angle) * speed,
      Math.sin(angle) * speed - 15,
      3,
      randomRange(0.32, 0.5),
      i % 2 === 0 ? PALETTE.sparkle : '#FFFFFF'
    );
  }
}

function spawnDashSmoke() {
  const rearX = state.facing > 0 ? state.x - 6 : state.x + PET_WIDTH + 6;
  const baseY = state.y + PET_HEIGHT - PIXEL_SIZE * 1.2;
  const colors = [PALETTE.smokeLight, PALETTE.smokeMid, PALETTE.smokeDark];

  // Layered thick cloud near the thruster tapering backward into smaller puffs
  for (let i = 0; i < 3; i += 1) {
    spawnSquareParticle(
      rearX + randomRange(-6, 6),
      baseY + randomRange(-10, 5),
      -state.facing * randomRange(45, 115),
      randomRange(-22, 14),
      i === 0 ? 2 : 1,
      randomRange(0.28, 0.55),
      colors[i % colors.length]
    );
  }
}

/**
 * Mode switching helpers
 */
function setMode(nextMode, durationSeconds) {
  state.mode = nextMode;
  state.modeTimer = durationSeconds;
  state.modeElapsed = 0;
  state.fxAcc = 0;
  state.smokeAcc = 0;
  state.stepDustAcc = 0;
}

function wakeFromSleep() {
  if (state.mode !== 'sleeping') {
    return;
  }

  setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
  state.vy = -310;
  state.isGrounded = false;
  state.cheerTimer = 0.25;

  spawnGlyphParticle(
    'bang',
    state.x + PET_WIDTH / 2 - 2,
    state.y - 18,
    0,
    -26,
    4,
    0.55,
    PALETTE.bang
  );
}

/**
 * Resets ClawPet to its bottom-right resting spot.
 */
function resetPosition() {
  state.x = clamp(window.innerWidth * 0.74, getMinX(), getMaxX());
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.facing = 1;
  state.isGrounded = true;
  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.landingSquashTimer = 0;
  state.cheerTimer = 0;
  setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
}

/**
 * Triggers a cheerful click jump with raised arms.
 */
function triggerJump() {
  if (state.isDragging) {
    return;
  }

  if (state.mode === 'sleeping') {
    wakeFromSleep();
    return;
  }

  setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.cheerTimer = BEHAVIOR.cheerSeconds;
  state.vy = PHYSICS.jumpVelocity;
  state.isGrounded = false;

  spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 4);
}

/**
 * Triggers a 360-degree mid-air pixel backflip with landing sparkles.
 */
function triggerBackflip() {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isFlipping = true;
  state.flipAngleDeg = 0;
  state.vy = PHYSICS.flipJumpVelocity;
  state.vx = state.facing * 95;
  state.isGrounded = false;

  spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 5);
}

/**
 * Launches ClawPet high and deploys the striped orange-and-white parachute.
 */
function triggerParachuteDrop(fromCurrentPosition = false) {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
  state.parachuteFoldTimer = 0;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.isGrounded = false;

  if (fromCurrentPosition) {
    state.isParachuting = true;
    state.pendingParachute = false;
    state.parachuteTime = 0;
    state.vy = Math.min(state.vy, PHYSICS.parachuteMaxFallSpeed * 0.45);
  } else {
    state.vx = 0;
    state.isParachuting = false;
    state.pendingParachute = true;
    state.vy = PHYSICS.parachuteLaunchVelocity;
    spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 6);
  }
}

/**
 * Starts the 3-phase rocket dash: charge-up -> high-speed smoke dash -> skid stop.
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
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.isGrounded = true;
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;

  setMode('dash-charge', BEHAVIOR.dashChargeSeconds);
  spawnDustBurst(state.x + PET_WIDTH / 2, state.y + PET_HEIGHT, 3);
}

/**
 * Triggers the joyful 4-beat pixel dance with floating musical notes.
 */
function triggerDance() {
  if (state.isDragging) {
    return;
  }

  state.isGrounded = true;
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
  setMode('dancing', randomRange(BEHAVIOR.minDanceSeconds, BEHAVIOR.maxDanceSeconds));
}

/**
 * Drops cool pixel sunglasses from above onto ClawPet's face.
 */
function triggerSunglasses() {
  if (state.isDragging) {
    return;
  }

  state.isGrounded = true;
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
  setMode('sunglasses', BEHAVIOR.sunglassesSeconds);
}

/**
 * Puts ClawPet into a cozy sleeping nap with floating pixel Zzz.
 */
function triggerSleep() {
  if (state.isDragging) {
    return;
  }

  state.isGrounded = true;
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
  setMode('sleeping', randomRange(BEHAVIOR.minSleepSeconds, BEHAVIOR.maxSleepSeconds));
}

/**
 * Triggers the happy blushing petting reaction with floating pixel hearts.
 */
function triggerPetted() {
  if (state.isDragging || !state.isGrounded) {
    return;
  }

  if (state.mode === 'sleeping') {
    wakeFromSleep();
    return;
  }

  state.vx = 0;
  setMode('petted', BEHAVIOR.pettedSeconds);
  spawnGlyphParticle(
    'heart',
    state.x + PET_WIDTH / 2 - 8,
    state.y - 10,
    randomRange(-14, 14),
    -38,
    3,
    0.9,
    PALETTE.heart,
    12
  );
}

/**
 * Autonomous behavior selector: blends walking, napping, dancing, sunglasses,
 * rocket dashes, and backflips organically.
 */
function chooseNextBehavior() {
  if (state.isWalkingPaused) {
    setMode('idle', BEHAVIOR.maxIdleSeconds);
    return;
  }

  if (state.mode === 'idle') {
    const roll = Math.random();
    if (roll < 0.44) {
      // Sideways walk biased away from edges
      setMode('walking', randomRange(BEHAVIOR.minWalkSeconds, BEHAVIOR.maxWalkSeconds));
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
    } else if (roll < 0.6) {
      triggerRocketDash();
    } else if (roll < 0.74) {
      triggerSleep();
    } else if (roll < 0.85) {
      triggerDance();
    } else if (roll < 0.94) {
      triggerSunglasses();
    } else {
      triggerBackflip();
    }
  } else {
    setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
  }
}

/**
 * Random eye blinking scheduler with occasional double-blink.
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
 * Steps physics simulation, multi-phase animations, and particles.
 */
function updatePhysics(dt) {
  state.animTime += dt;
  state.modeElapsed += dt;

  if (state.cheerTimer > 0) {
    state.cheerTimer = Math.max(0, state.cheerTimer - dt);
  }
  if (state.parachuteFoldTimer > 0) {
    state.parachuteFoldTimer = Math.max(0, state.parachuteFoldTimer - dt);
  }
  if (state.landingSquashTimer > 0) {
    state.landingSquashTimer = Math.max(0, state.landingSquashTimer - dt);
  }
  if (state.petRubResetTimer > 0) {
    state.petRubResetTimer -= dt;
    if (state.petRubResetTimer <= 0) {
      state.petRubCount = 0;
      state.petRubLastDir = 0;
    }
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

    // Curious random eye glances while standing idle
    if (state.mode === 'idle') {
      state.idleLookTimer -= dt;
      if (state.idleLookTimer <= 0) {
        const dirs = [-1, 0, 0, 1];
        state.idleLookDir = dirs[Math.floor(Math.random() * dirs.length)];
        state.idleLookTimer = randomRange(1.0, 2.6);
      }
    }

    // Emit mode-specific floating pixel FX (Zzz, musical notes, hearts, sparkles)
    if (state.mode === 'sleeping') {
      state.fxAcc += dt;
      if (state.fxAcc >= 0.95) {
        state.fxAcc = 0;
        spawnGlyphParticle(
          'zzz',
          state.x + PET_WIDTH - 10,
          state.y + 4,
          10,
          -24,
          3,
          1.4,
          PALETTE.zzz,
          10
        );
      }
    } else if (state.mode === 'dancing') {
      state.fxAcc += dt;
      if (state.fxAcc >= 0.55) {
        state.fxAcc = 0;
        const side = Math.random() < 0.5 ? -1 : 1;
        spawnGlyphParticle(
          'note',
          state.x + PET_WIDTH / 2 + side * 22,
          state.y - 6,
          side * 16,
          -34,
          3,
          0.95,
          Math.random() < 0.65 ? PALETTE.note : '#FFFFFF',
          14
        );
      }
    } else if (state.mode === 'petted') {
      state.fxAcc += dt;
      if (state.fxAcc >= 0.38) {
        state.fxAcc = 0;
        spawnGlyphParticle(
          'heart',
          state.x + randomRange(10, PET_WIDTH - 16),
          state.y - 8,
          randomRange(-16, 16),
          -38,
          3,
          0.85,
          PALETTE.heart,
          12
        );
      }
    } else if (state.mode === 'sunglasses') {
      // One-shot sparkle burst right when the sunglasses land on the eyes
      if (state.modeElapsed >= 0.34 && state.fxAcc === 0) {
        state.fxAcc = 1;
        spawnSparkleBurst(state.x + PET_WIDTH / 2, state.y + 14, 4);
      }
    }

    const isFixedAction =
      state.mode === 'dash-charge' ||
      state.mode === 'dashing' ||
      state.mode === 'dash-skid' ||
      state.mode === 'dancing' ||
      state.mode === 'sunglasses' ||
      state.mode === 'petted' ||
      state.mode === 'sleeping';

    if (state.isWalkingPaused && !isFixedAction) {
      state.mode = 'idle';
      state.vx = 0;
    } else {
      state.modeTimer -= dt;

      if (state.mode === 'dash-charge') {
        // Phase 1: brief crouch ignition before blasting off
        state.vx = 0;
        if (state.modeTimer <= 0) {
          setMode('dashing', randomRange(BEHAVIOR.dashMinSeconds, BEHAVIOR.dashMaxSeconds));
          spawnDashSmoke();
        }
      } else if (state.mode === 'dashing') {
        // Phase 2: high-speed rocket zoom with thick pixel smoke trail
        state.vx = state.facing * PHYSICS.dashSpeed;
        state.x += state.vx * dt;

        state.smokeAcc += dt;
        while (state.smokeAcc >= 0.024) {
          state.smokeAcc -= 0.024;
          spawnDashSmoke();
        }

        const hitLeft = state.x <= minX;
        const hitRight = state.x >= maxX;
        if (hitLeft || hitRight || state.modeTimer <= 0) {
          if (hitLeft) {
            state.x = minX;
            state.facing = 1;
          } else if (hitRight) {
            state.x = maxX;
            state.facing = -1;
          }
          setMode('dash-skid', BEHAVIOR.dashSkidSeconds);
          spawnDustBurst(state.x + PET_WIDTH / 2, state.y + PET_HEIGHT, 5);
        }
      } else if (state.mode === 'dash-skid') {
        // Phase 3: braking skid deceleration with foot dust
        state.vx *= Math.max(0, 1 - dt * 11);
        state.x = clamp(state.x + state.vx * dt, minX, maxX);
        state.smokeAcc += dt;
        if (state.smokeAcc >= 0.06) {
          state.smokeAcc = 0;
          spawnSquareParticle(
            state.x + PET_WIDTH / 2 + state.facing * 14,
            state.y + PET_HEIGHT - 4,
            state.facing * 30,
            -18,
            1,
            0.25,
            PALETTE.smokeLight
          );
        }

        if (state.modeTimer <= 0) {
          state.vx = 0;
          state.cheerTimer = 0.22;
          setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
        }
      } else if (state.mode === 'walking') {
        state.vx = state.facing * PHYSICS.walkSpeed;
        state.x += state.vx * dt;

        // Subtle occasional footstep pixel dust
        state.stepDustAcc += dt;
        if (state.stepDustAcc >= 0.34) {
          state.stepDustAcc = 0;
          spawnSquareParticle(
            state.x + PET_WIDTH / 2 - state.facing * 12,
            state.y + PET_HEIGHT - 3,
            -state.facing * 18,
            -10,
            0.8,
            0.24,
            PALETTE.smokeMid
          );
        }

        if (state.x <= minX) {
          state.x = minX;
          state.facing = 1;
        } else if (state.x >= maxX) {
          state.x = maxX;
          state.facing = -1;
        }

        if (state.modeTimer <= 0) {
          chooseNextBehavior();
        }
      } else if (state.modeTimer <= 0) {
        chooseNextBehavior();
      }
    }
  } else {
    // Deploy pending parachute as upward momentum nears apex.
    if (state.pendingParachute && state.vy >= -30) {
      state.pendingParachute = false;
      state.isParachuting = true;
      state.parachuteTime = 0;
    }

    if (state.isFlipping) {
      // Smooth full 360-degree spin during backflip jump.
      state.flipAngleDeg += state.facing * 640 * dt;
      if (Math.abs(state.flipAngleDeg) >= 360) {
        state.flipAngleDeg = 0;
        state.isFlipping = false;
      }
    }

    if (state.isParachuting) {
      // Gentle swinging parachute descent.
      state.parachuteTime += dt;
      state.vy = Math.min(state.vy + PHYSICS.gravity * 0.2 * dt, PHYSICS.parachuteMaxFallSpeed);
      const swayVx =
        Math.cos(state.parachuteTime * PHYSICS.parachuteSwayFrequency) *
        PHYSICS.parachuteSwayAmplitude;

      state.x = clamp(state.x + (state.vx + swayVx) * dt, minX, maxX);
      state.vx *= Math.max(0, 1 - dt * 3.5);
      state.y += state.vy * dt;
    } else {
      // Standard ballistic arc with gravity and wall bounce.
      state.vy += PHYSICS.gravity * dt;
      state.x += state.vx * dt;
      state.y += state.vy * dt;
      state.vx *= Math.max(0, 1 - PHYSICS.airHorizontalFriction * dt);

      if (state.x <= minX) {
        state.x = minX;
        state.vx = Math.abs(state.vx) * PHYSICS.wallBounce;
        state.facing = 1;
      } else if (state.x >= maxX) {
        state.x = maxX;
        state.vx = -Math.abs(state.vx) * PHYSICS.wallBounce;
        state.facing = -1;
      }

      if (state.y < 14) {
        state.y = 14;
        state.vy = Math.abs(state.vy) * 0.2;
      }
    }

    // Landing on floor.
    if (state.y >= groundY) {
      const landedFromParachute = state.isParachuting;
      const landedFromFlip = state.isFlipping || Math.abs(state.flipAngleDeg) > 10;

      state.y = groundY;
      state.vy = 0;
      state.vx = 0;
      state.isGrounded = true;
      state.isParachuting = false;
      state.pendingParachute = false;
      state.isFlipping = false;
      state.flipAngleDeg = 0;
      state.landingSquashTimer = BEHAVIOR.landingSquashSeconds;

      if (landedFromParachute) {
        state.parachuteFoldTimer = BEHAVIOR.parachuteFoldSeconds;
        spawnDustBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT, 3);
      } else if (landedFromFlip) {
        state.cheerTimer = 0.3;
        spawnSparkleBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT / 2, 5);
        spawnDustBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT, 4);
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
    p.age += dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    const swayOffset = p.sway ? Math.sin(p.age * 5.2) * p.sway * dt : 0;
    p.x += p.vx * dt + swayOffset;
    p.y += p.vy * dt;
    if (p.kind === 'square') {
      p.vx *= Math.max(0, 1 - dt * 2.4);
    }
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
 * Draws the striped orange-and-white dome parachute with progressive opening.
 */
function drawParachuteCanopy(swayOffsetPx) {
  const openProgress = clamp(state.parachuteTime / BEHAVIOR.parachuteOpenSeconds, 0, 1);

  const getStripeColor = (x) => {
    if (x <= 0) return PALETTE.canopyOrange;
    if (x <= 2) return PALETTE.canopyWhite;
    if (x <= 5) return PALETTE.canopyOrange;
    if (x <= 7) return PALETTE.canopyWhite;
    if (x <= 10) return PALETTE.canopyOrange;
    if (x <= 12) return PALETTE.canopyWhite;
    return PALETTE.canopyOrange;
  };

  if (openProgress < 0.5) {
    // Stage 1: compact unfolding bundle popping upward
    const compactRows = [
      [-8, 4, 9],
      [-7, 3, 10],
      [-6, 2, 11],
      [-5, 3, 10],
    ];
    for (const [ry, sx, ex] of compactRows) {
      for (let x = sx; x <= ex; x += 1) {
        fillPx(x, ry, 1, 1, getStripeColor(x));
      }
    }
    fillPx(3, -4, 1, 3, PALETTE.cord);
    fillPx(10, -4, 1, 3, PALETTE.cord);
    return;
  }

  // Stage 2: full curved striped canopy with pixel harness cords
  const domeRows = [
    [-11, 3, 10],
    [-10, 1, 12],
    [-9, 0, 13],
    [-8, -1, 14],
    [-7, -2, 15],
    [-6, -2, 15],
  ];

  const cordSteps = [
    [-1, -5], [0, -4], [0, -3], [1, -2], [1, -1],
    [4, -5], [3, -4], [3, -3], [2, -2], [2, -1],
    [9, -5], [10, -4], [10, -3], [11, -2], [11, -1],
    [14, -5], [13, -4], [13, -3], [12, -2], [12, -1],
  ];

  for (const [cx, cy] of cordSteps) {
    fillPx(cx + swayOffsetPx, cy, 1, 1, PALETTE.cord);
  }

  for (const [ry, startX, endX] of domeRows) {
    for (let x = startX; x <= endX; x += 1) {
      let color = getStripeColor(x);
      if (ry === -6 && (x === -2 || x === 15)) {
        color = PALETTE.canopyTrim;
      }
      fillPx(x + swayOffsetPx, ry, 1, 1, color);
    }
  }
}

/**
 * Draws the 3-stage collapsing parachute settling over ClawPet's head on landing.
 */
function drawCollapsedParachute() {
  const progress = 1 - state.parachuteFoldTimer / BEHAVIOR.parachuteFoldSeconds;

  let rows;
  if (progress < 0.35) {
    rows = [
      [-3, 1, 12],
      [-2, -1, 14],
      [-1, -2, 15],
    ];
  } else if (progress < 0.72) {
    rows = [
      [-2, 0, 13],
      [-1, -1, 14],
      [0, 0, 13],
    ];
  } else {
    rows = [
      [-1, 2, 11],
      [0, 1, 12],
    ];
  }

  for (const [ry, startX, endX] of rows) {
    for (let x = startX; x <= endX; x += 1) {
      const isWhite = (x >= 1 && x <= 2) || (x >= 6 && x <= 7) || (x >= 11 && x <= 12);
      fillPx(x, ry, 1, 1, isWhite ? PALETTE.canopyWhite : PALETTE.canopyOrange);
    }
  }
}

/**
 * Draws silver side rocket boosters and multi-layered flickering thruster flames.
 */
function drawRocketBoosters(isCharging) {
  const flameFrame = Math.floor(state.animTime * 24) % 2;
  const yShift = isCharging ? 1 : 0;

  // Metallic left and right rocket pods
  fillPx(0, 1 + yShift, 2, 5, PALETTE.boosterMain);
  fillPx(0, 1 + yShift, 1, 5, PALETTE.boosterDark);
  fillPx(1, 1 + yShift, 1, 1, PALETTE.boosterLight);

  fillPx(12, 1 + yShift, 2, 5, PALETTE.boosterMain);
  fillPx(13, 1 + yShift, 1, 5, PALETTE.boosterDark);
  fillPx(12, 1 + yShift, 1, 1, PALETTE.boosterLight);

  // Thruster flames underneath
  const outerH = isCharging ? 1 : flameFrame === 0 ? 3 : 2;
  const innerH = isCharging ? 1 : flameFrame === 0 ? 2 : 1;

  fillPx(0, 6 + yShift, 2, outerH, PALETTE.flameOuter);
  fillPx(1, 6 + yShift, 1, innerH, PALETTE.flameInner);
  if (!isCharging && flameFrame === 0) {
    fillPx(1, 6, 1, 1, PALETTE.flameCore);
  }

  fillPx(12, 6 + yShift, 2, outerH, PALETTE.flameOuter);
  fillPx(12, 6 + yShift, 1, innerH, PALETTE.flameInner);
  if (!isCharging && flameFrame === 0) {
    fillPx(12, 6, 1, 1, PALETTE.flameCore);
  }
}

/**
 * Draws crisp pixel-art sunglasses dropping smoothly onto ClawPet's face
 * with a sweeping white diagonal lens glint.
 */
function drawSunglasses(eyeBaseY) {
  const dropProgress = clamp(state.modeElapsed / 0.34, 0, 1);
  // Ease-out drop from above the head down onto eye level
  const eased = 1 - Math.pow(1 - dropProgress, 3);
  const glassesY = Math.round(-8 + (eyeBaseY - -8) * eased);

  // Bridge & temples across the face
  fillPx(2, glassesY, 10, 1, PALETTE.glassesFrame);
  // Left lens (3x2) and right lens (3x2)
  fillPx(3, glassesY, 3, 2, PALETTE.glassesFrame);
  fillPx(8, glassesY, 3, 2, PALETTE.glassesFrame);
  fillPx(4, glassesY + 1, 1, 1, PALETTE.glassesLens);
  fillPx(9, glassesY + 1, 1, 1, PALETTE.glassesLens);

  // Diagonal white pixel shine sweeping across lenses after landing
  const glintPhase = (state.modeElapsed - 0.34) % 1.4;
  if (state.modeElapsed > 0.34 && glintPhase < 0.32) {
    const step = Math.floor((glintPhase / 0.32) * 3);
    fillPx(3 + step, glassesY, 1, 1, PALETTE.glassesGlint);
    fillPx(8 + step, glassesY, 1, 1, PALETTE.glassesGlint);
    if (step > 0) {
      fillPx(3 + step - 1, glassesY + 1, 1, 1, PALETTE.glassesGlint);
      fillPx(8 + step - 1, glassesY + 1, 1, 1, PALETTE.glassesGlint);
    }
  }
}

/**
 * Draws happy ^ ^ pixel eyes.
 */
function drawHappyEyes(baseY, shiftX = 0) {
  fillPx(3 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
  fillPx(4 + shiftX, baseY, 1, 1, PALETTE.eye);
  fillPx(5 + shiftX, baseY + 1, 1, 1, PALETTE.eye);

  fillPx(8 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
  fillPx(9 + shiftX, baseY, 1, 1, PALETTE.eye);
  fillPx(10 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
}

/**
 * Computes subtle eye tracking offset (-1, 0, +1) toward nearby cursor when idle.
 */
function getLookOffset(isWalking, isDashing) {
  if (isWalking || isDashing) {
    return state.facing;
  }

  if (state.isDragging && Math.abs(state.dragVelocityX) > 35) {
    return Math.sign(state.dragVelocityX);
  }

  if (state.mode === 'idle' && pointer.active) {
    const centerX = state.x + PET_WIDTH / 2;
    const centerY = state.y + PET_HEIGHT / 2;
    const dx = pointer.x - centerX;
    const dy = pointer.y - centerY;
    if (Math.hypot(dx, dy) < 220) {
      if (dx < -22) return -1;
      if (dx > 22) return 1;
      return 0;
    }
  }

  return state.mode === 'idle' ? state.idleLookDir : 0;
}

/**
 * Renders ClawPet's current pixel-art frame onto petCanvas.
 */
function renderPetSprite() {
  petCtx.clearRect(0, 0, petCanvas.width, petCanvas.height);

  const isWalking = state.isGrounded && !state.isDragging && state.mode === 'walking';
  const isDashCharge = state.isGrounded && !state.isDragging && state.mode === 'dash-charge';
  const isDashing = state.isGrounded && !state.isDragging && state.mode === 'dashing';
  const isDashSkid = state.isGrounded && !state.isDragging && state.mode === 'dash-skid';
  const isSleeping = state.isGrounded && !state.isDragging && state.mode === 'sleeping';
  const isDancing = state.isGrounded && !state.isDragging && state.mode === 'dancing';
  const isSunglasses = state.isGrounded && !state.isDragging && state.mode === 'sunglasses';
  const isPetted = state.isGrounded && !state.isDragging && state.mode === 'petted';
  const isAirborne = !state.isGrounded && !state.isDragging;
  const isSquashed = state.landingSquashTimer > 0 && state.isGrounded;
  const isArmsUp = state.isDragging || state.isParachuting || isAirborne || state.cheerTimer > 0;

  const isIdle = state.isGrounded && !state.isDragging && state.mode === 'idle';
  const breatheDip = isIdle && Math.sin(state.animTime * 2.4) > 0.52 ? 1 : 0;
  const lookX = getLookOffset(isWalking, isDashing);

  // 1. Parachute canopy drawn behind/above character
  if (state.isParachuting) {
    const canopySway = Math.round(
      Math.sin(state.parachuteTime * PHYSICS.parachuteSwayFrequency) * 0.85
    );
    drawParachuteCanopy(canopySway);
  }

  // 2. Character pose rendering
  if (isSleeping) {
    // Cozy sleeping loaf pose (inspired by 00:08 - 00:10)
    const sleepBreath = Math.sin(state.animTime * 1.9) > 0.35 ? 1 : 0;
    fillPx(2, 3 + sleepBreath, 10, 5 - sleepBreath, PALETTE.body);
    fillPx(0, 5 + sleepBreath, 2, 2, PALETTE.body);
    fillPx(12, 5 + sleepBreath, 2, 2, PALETTE.body);

    // Closed peaceful sleeping eyes
    fillPx(4, 5 + sleepBreath, 2, 1, PALETTE.eye);
    fillPx(8, 5 + sleepBreath, 2, 1, PALETTE.eye);

    // Tiny cozy floor highlight swoosh beside curled body
    fillPx(-2, 7, 2, 1, PALETTE.smokeLight);
  } else if (isDancing) {
    // Rhythmic 4-beat pixel dance
    const beat = Math.floor(state.animTime * 6.5) % 4;
    const grooveX = beat === 1 ? 1 : beat === 3 ? -1 : 0;
    const bounceY = beat % 2 === 1 ? -1 : 0;

    fillPx(2 + grooveX, bounceY, 10, 6, PALETTE.body);

    // Alternating party arms up/down!
    if (beat % 2 === 0) {
      fillPx(0 + grooveX, -1 + bounceY, 2, 2, PALETTE.body);
      fillPx(1 + grooveX, 1 + bounceY, 1, 1, PALETTE.body);
      fillPx(12 + grooveX, 3 + bounceY, 2, 2, PALETTE.body);
    } else {
      fillPx(0 + grooveX, 3 + bounceY, 2, 2, PALETTE.body);
      fillPx(12 + grooveX, -1 + bounceY, 2, 2, PALETTE.body);
      fillPx(12 + grooveX, 1 + bounceY, 1, 1, PALETTE.body);
    }

    // Bouncing legs
    const legXs = [3, 5, 8, 10];
    legXs.forEach((lx, i) => {
      const lifted = (i + beat) % 2 === 0;
      fillPx(lx + grooveX, 6 + bounceY, 1, lifted ? 1 : 2, PALETTE.body);
    });

    drawHappyEyes(2 + bounceY, grooveX);
  } else {
    // Standard / Walking / Dash / Jump / Drag / Sunglasses / Petted body
    const dashHoverY = isDashing ? (Math.floor(state.animTime * 16) % 2 === 0 ? -1 : -2) : 0;
    const petBounceY = isPetted && Math.floor(state.animTime * 7) % 2 === 0 ? 1 : 0;
    const squashDip = isSquashed || isDashCharge ? 1 : 0;
    const walkFrame = Math.floor(state.animTime * 9) % 4;
    const walkBobY = isWalking && walkFrame % 2 === 1 ? -1 : 0;

    const bodyY = breatheDip + dashHoverY + petBounceY + squashDip + walkBobY;
    const bodyH = clamp(6 - breatheDip - squashDip, 5, 6);
    fillPx(2, bodyY, 10, bodyH, PALETTE.body);

    // Arms or Rocket Boosters
    if (isDashing || isDashCharge) {
      drawRocketBoosters(isDashCharge);
    } else if (isArmsUp) {
      fillPx(0, -1 + dashHoverY, 2, 2, PALETTE.body);
      fillPx(1, 1 + dashHoverY, 1, 1, PALETTE.body);
      fillPx(12, -1 + dashHoverY, 2, 2, PALETTE.body);
      fillPx(12, 1 + dashHoverY, 1, 1, PALETTE.body);
    } else if (isDashSkid) {
      // Leaning arms braced forward during skid brake
      fillPx(0, 1, 2, 2, PALETTE.body);
      fillPx(12, 1, 2, 2, PALETTE.body);
    } else if (isWalking) {
      const leftSwing = walkFrame === 1 ? -1 : walkFrame === 3 ? 1 : 0;
      const rightSwing = -leftSwing;
      fillPx(0, 2 + leftSwing + walkBobY, 2, 2, PALETTE.body);
      fillPx(12, 2 + rightSwing + walkBobY, 2, 2, PALETTE.body);
    } else {
      const armY = 2 + breatheDip + petBounceY + squashDip;
      fillPx(0, armY, 2, 2, PALETTE.body);
      fillPx(12, armY, 2, 2, PALETTE.body);
    }

    // Four short bottom legs
    const legXs = [3, 5, 8, 10];
    if (isDashing) {
      for (const lx of legXs) {
        fillPx(lx, 5 + dashHoverY, 1, 1, PALETTE.body);
      }
    } else if (isWalking) {
      // 4-frame crisp pixel gait
      legXs.forEach((lx, index) => {
        const isLifted = (index + walkFrame) % 2 === 0;
        fillPx(lx, 6, 1, isLifted ? 1 : 2, PALETTE.body);
      });
    } else if (state.isDragging) {
      const wiggle = Math.floor(state.animTime * 11) % 2;
      legXs.forEach((lx, index) => {
        const short = (index + wiggle) % 2 === 0;
        fillPx(lx, 6, 1, short ? 1 : 2, PALETTE.body);
      });
    } else {
      const legH = isSquashed ? 1 : 2;
      const legY = isSquashed ? 7 : 6;
      for (const lx of legXs) {
        fillPx(lx, legY + dashHoverY, 1, legH, PALETTE.body);
      }
    }

    // Facial expressions
    const eyeBaseY = 2 + breatheDip + dashHoverY + petBounceY + squashDip + walkBobY;

    if (state.isParachuting || isPetted) {
      drawHappyEyes(eyeBaseY);
      if (isPetted) {
        // Cute pixel rosy blush cheeks
        fillPx(3, eyeBaseY + 2, 1, 1, PALETTE.blush);
        fillPx(10, eyeBaseY + 2, 1, 1, PALETTE.blush);
      }
    } else if (isDashCharge) {
      // Determined narrowed eyes before takeoff
      fillPx(4 + state.facing, eyeBaseY + 1, 2, 1, PALETTE.eye);
      fillPx(8 + state.facing, eyeBaseY + 1, 2, 1, PALETTE.eye);
    } else if (state.isBlinking && !isDashing && !isSunglasses) {
      fillPx(4 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
      fillPx(9 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
    } else {
      fillPx(4 + lookX, eyeBaseY, 1, 2, PALETTE.eye);
      fillPx(9 + lookX, eyeBaseY, 1, 2, PALETTE.eye);
    }

    if (isSunglasses) {
      drawSunglasses(eyeBaseY);
    }
  }

  // 3. Collapsing parachute resting on head after landing
  if (state.parachuteFoldTimer > 0) {
    drawCollapsedParachute();
  }
}

/**
 * Renders square pixel particles and bitmap glyphs on the fullscreen FX layer.
 */
function renderParticles() {
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);

  for (const p of particles) {
    const alpha = clamp(p.life / p.maxLife, 0, 1);
    fxCtx.globalAlpha = alpha;
    fxCtx.fillStyle = p.color;

    if (p.kind === 'square') {
      const stepSize = Math.max(
        PIXEL_SIZE,
        Math.round((p.size * (0.45 + 0.55 * alpha)) / PIXEL_SIZE) * PIXEL_SIZE
      );
      fxCtx.fillRect(
        Math.round(p.x / PIXEL_SIZE) * PIXEL_SIZE,
        Math.round(p.y / PIXEL_SIZE) * PIXEL_SIZE,
        stepSize,
        stepSize
      );
    } else if (p.kind === 'glyph') {
      const baseX = Math.round(p.x);
      const baseY = Math.round(p.y);
      const scale = p.pixelScale;
      for (let row = 0; row < p.glyph.length; row += 1) {
        const line = p.glyph[row];
        for (let col = 0; col < line.length; col += 1) {
          if (line[col] === 'X') {
            fxCtx.fillRect(baseX + col * scale, baseY + row * scale, scale, scale);
          }
        }
      }
    }
  }

  fxCtx.globalAlpha = 1;
}

/**
 * Updates DOM transforms (position + subtle tilt/flip rotation) and draws canvases.
 */
function render() {
  petEl.classList.toggle('is-dragging', state.isDragging);
  petEl.style.transform = `translate3d(${Math.round(state.x)}px, ${Math.round(state.y)}px, 0)`;

  // Subtle tilt for parachute sway, rocket skid, drag velocity, or 360 backflip
  let canvasRotationDeg = 0;
  if (state.isFlipping) {
    canvasRotationDeg = state.flipAngleDeg;
  } else if (state.isParachuting) {
    canvasRotationDeg = Math.sin(state.parachuteTime * PHYSICS.parachuteSwayFrequency) * 6.5;
  } else if (state.isDragging) {
    canvasRotationDeg = clamp(state.dragVelocityX * 0.02, -14, 14);
  } else if (state.mode === 'dash-skid') {
    canvasRotationDeg = -state.facing * 8;
  }

  petCanvas.style.transform =
    Math.abs(canvasRotationDeg) > 0.1 ? `rotate(${canvasRotationDeg.toFixed(1)}deg)` : '';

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
 * Tracks gentle back-and-forth mouse movement over the pet to trigger petting love!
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

/**
 * Pointer and keyboard interaction handlers
 */
window.addEventListener('mousemove', (event) => {
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  pointer.active = true;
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
    state.isFlipping = false;
    state.flipAngleDeg = 0;
    setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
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
      state.landingSquashTimer = BEHAVIOR.landingSquashSeconds;
      spawnDustBurst(state.x + PET_WIDTH / 2, groundY + PET_HEIGHT, 3);
    } else if (
      heightAboveGround >= PHYSICS.parachuteDeployHeight &&
      Math.abs(state.dragVelocityX) < 520
    ) {
      // High drop automatically deploys the striped pixel parachute!
      state.vx = clamp(state.dragVelocityX * 0.2, -160, 160);
      state.vy = 20;
      state.isGrounded = false;
      triggerParachuteDrop(true);
    } else {
      state.vx = clamp(state.dragVelocityX * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.vy = clamp(state.dragVelocityY * 0.45, -PHYSICS.maxThrowSpeed, PHYSICS.maxThrowSpeed);
      state.isGrounded = false;
    }
  } else {
    // Click behavior: wake if sleeping; double-click -> parachute; every 4th click -> backflip; otherwise jump!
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
  switch (action) {
    case 'jump':
      triggerJump();
      break;
    case 'parachute':
      triggerParachuteDrop(false);
      break;
    case 'dash':
      triggerRocketDash();
      break;
    case 'dance':
      triggerDance();
      break;
    case 'sunglasses':
      triggerSunglasses();
      break;
    case 'backflip':
      triggerBackflip();
      break;
    case 'sleep':
      triggerSleep();
      break;
    case 'love':
      triggerPetted();
      break;
    case 'toggle-walk':
      state.isWalkingPaused = !state.isWalkingPaused;
      if (state.isWalkingPaused) {
        setMode('idle', BEHAVIOR.maxIdleSeconds);
        state.vx = 0;
      } else {
        state.modeTimer = 0.5;
      }
      break;
    case 'reset':
      resetPosition();
      break;
    default:
      break;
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
