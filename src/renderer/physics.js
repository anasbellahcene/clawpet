// Per-frame simulation: grounded behaviors (walk, chase, seek food, dash phases,
// window riding) and airborne motion (ballistic arcs, targeted/rocket jumps,
// backflip spin, parachute sway, landing on windows or the floor).
import { BEHAVIOR, NEED_BUBBLES, PALETTE, PET_HEIGHT, PET_WIDTH, PHYSICS } from './config.js';
import {
  chooseNextBehavior,
  finishEating,
  hopOff,
  jumpTo,
  setMode,
  spawnCrumbs,
  startEating,
  startSeekingFood,
} from './actions.js';
import { getFood, hasLandedFood } from './food.js';
import { mostUrgentNeed, moveSpeedFactor, needs } from './needs.js';
import {
  spawnDashSmoke,
  spawnDustBurst,
  spawnGlyphParticle,
  spawnSparkleBurst,
  spawnSquareParticle,
} from './particles.js';
import { clamp, getGroundY, getMaxX, getMinX, pointer, randomRange, state, WALKING_MODES } from './state.js';
import {
  displays,
  findAnySegment,
  findLanding,
  findSupport,
  getSurfaceY,
  getWalkBounds,
  petCenterX,
} from './world.js';

// Modes that run to completion even while autonomous walking is paused.
const FIXED_ACTION_MODES = new Set([
  'dash-charge',
  'dashing',
  'dash-skid',
  'dancing',
  'sunglasses',
  'petted',
  'sleeping',
  'seeking',
  'eating',
]);

// Modes a freshly landed snack can interrupt.
const INTERRUPTIBLE_FOR_FOOD = new Set(['idle', 'walking', 'chasing']);

const CROSS_TIMEOUT_SECONDS = 1.5;
let crossTimer = 0;

function tickTimers(dt) {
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
  if (state.startleCooldown > 0) {
    state.startleCooldown -= dt;
  }
  if (state.petRubResetTimer > 0) {
    state.petRubResetTimer -= dt;
    if (state.petRubResetTimer <= 0) {
      state.petRubCount = 0;
      state.petRubLastDir = 0;
    }
  }
  if (state.isCrossingDisplay) {
    crossTimer += dt;
    if (crossTimer > CROSS_TIMEOUT_SECONDS) {
      state.isCrossingDisplay = false;
      state.facing = -state.facing;
    }
  }
}

/** Asks the main process to move the pet window to the display on side `dir`. */
function requestCrossDisplay(dir) {
  state.isCrossingDisplay = true;
  crossTimer = 0;
  window.clawpet.crossDisplay(dir);
}

function hasDisplayOn(dir) {
  return dir < 0 ? displays.hasLeft : displays.hasRight;
}

/** Emits mode-specific floating pixel FX (Zzz, notes, hearts, sparkles, hunger). */
function emitModeFx(dt) {
  if (state.mode === 'sleeping') {
    state.fxAcc += dt;
    if (state.fxAcc >= 0.95) {
      state.fxAcc = 0;
      spawnGlyphParticle('zzz', state.x + PET_WIDTH - 10, state.y + 4, 10, -24, 3, 1.4, PALETTE.zzz, 10);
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
  } else if (state.mode === 'eating') {
    state.fxAcc += dt;
    if (state.fxAcc >= 0.2) {
      state.fxAcc = 0;
      spawnCrumbs();
    }
  }

  // Only when something is wrong: a small bubble with what it needs most.
  const need = mostUrgentNeed();
  if (need && (state.mode === 'idle' || state.mode === 'walking')) {
    state.needBubbleAcc += dt;
    if (state.needBubbleAcc >= 8) {
      state.needBubbleAcc = 0;
      const bubble = NEED_BUBBLES[need];
      spawnGlyphParticle(bubble.glyph, state.x + PET_WIDTH / 2 + 10, state.y - 16, 6, -18, 3, 1.8, bubble.color, 6);
    }
  } else {
    state.needBubbleAcc = 0;
  }
}

/**
 * Keeps the pet attached to the window it stands on: follows it when it moves
 * and falls when it closes, minimises or gets covered. Returns false on fall.
 */
function followPlatform() {
  if (state.platformId == null) {
    return true;
  }
  const any = findAnySegment(state.platformId);
  if (any && any.wx !== state.platformWx) {
    state.x += any.wx - state.platformWx;
    state.platformWx = any.wx;
  }
  if (findSupport(state.platformId, petCenterX())) {
    return true;
  }
  state.platformId = null;
  state.isGrounded = false;
  state.vy = 0;
  state.vx = 0;
  return false;
}

/** Horizontal target and speed for the ground-moving modes. Returns null to stop. */
function groundTravel(bounds) {
  const cx = petCenterX();
  const baseSpeed = PHYSICS.walkSpeed * moveSpeedFactor();

  if (state.mode === 'walking') {
    return { dir: state.facing, speed: baseSpeed };
  }

  if (state.mode === 'chasing') {
    const dx = pointer.x - cx;
    if (!pointer.active || Math.abs(dx) < 40) {
      state.cheerTimer = 0.25;
      setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
      return null;
    }
    return { dir: Math.sign(dx), speed: baseSpeed * 1.25 };
  }

  // seeking
  const food = getFood(state.targetFoodId);
  if (!food || !food.landed) {
    if (!startSeekingFood()) {
      setMode('idle', 0.6);
    }
    return null;
  }

  const petBottom = state.y + PET_HEIGHT;
  const sameSurface = food.platformId === state.platformId && Math.abs(food.bottom - petBottom) < 6;
  if (!sameSurface) {
    jumpTo(food.x, food.bottom, { rocket: food.bottom < petBottom - 100, ignoreCurrent: true });
    return null;
  }

  const reachableX = clamp(food.x, bounds.min + PET_WIDTH / 2, bounds.max + PET_WIDTH / 2);
  if (Math.abs(food.x - cx) < 28 || Math.abs(reachableX - cx) < 3) {
    startEating(food);
    return null;
  }
  return { dir: Math.sign(food.x - cx), speed: baseSpeed * 1.4 };
}

function updateGroundMovement(dt, bounds) {
  const travel = groundTravel(bounds);
  if (!travel) {
    return;
  }

  state.facing = travel.dir >= 0 ? 1 : -1;
  state.vx = state.facing * travel.speed;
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

  const hitMin = state.x <= bounds.min;
  const hitMax = state.x >= bounds.max;
  if (hitMin || hitMax) {
    const dir = hitMin ? -1 : 1;
    state.x = hitMin ? bounds.min : bounds.max;

    if (state.mode === 'walking' && !state.isCrossingDisplay) {
      // Decide once per edge: hop off the window, walk to the next display, or turn.
      if (bounds.onPlatform && Math.random() < 0.35) {
        hopOff(dir);
        return;
      }
      if (!bounds.onPlatform && hasDisplayOn(dir) && Math.random() < 0.6) {
        requestCrossDisplay(dir);
      } else {
        state.facing = -dir;
      }
    }
  }

  if (state.modeTimer <= 0) {
    if (state.mode === 'walking') {
      chooseNextBehavior();
    } else {
      setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
    }
  }
}

function updateGrounded(dt) {
  if (!followPlatform()) {
    return;
  }

  state.y = getSurfaceY();
  state.vy = 0;
  const bounds = getWalkBounds();

  // Curious random eye glances while standing idle
  if (state.mode === 'idle') {
    state.idleLookTimer -= dt;
    if (state.idleLookTimer <= 0) {
      const dirs = [-1, 0, 0, 1];
      state.idleLookDir = dirs[Math.floor(Math.random() * dirs.length)];
      state.idleLookTimer = randomRange(1.0, 2.6);
    }
  }

  emitModeFx(dt);

  // Snacks win over idling, strolling or chasing the cursor, and the smell
  // wakes up a pet that is napping without being exhausted.
  if (hasLandedFood()) {
    if (state.mode === 'sleeping' && needs.energy >= 40 && state.modeElapsed > 1) {
      state.cheerTimer = 0.3;
      setMode('idle', 0.5);
    }
    if (INTERRUPTIBLE_FOR_FOOD.has(state.mode)) {
      startSeekingFood();
    }
  }

  if (state.isWalkingPaused && !FIXED_ACTION_MODES.has(state.mode)) {
    state.mode = 'idle';
    state.vx = 0;
    return;
  }

  state.modeTimer -= dt;

  if (WALKING_MODES.has(state.mode)) {
    updateGroundMovement(dt, bounds);
  } else if (state.mode === 'sleeping') {
    // A tired pet sleeps until it's rested, then gets up on its own.
    if ((state.modeElapsed > 4 && needs.energy >= 98) || state.modeTimer <= 0) {
      state.cheerTimer = 0.25;
      setMode('idle', randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds));
    }
  } else if (state.mode === 'eating') {
    state.vx = 0;
    if (state.modeTimer <= 0) {
      finishEating();
    }
  } else if (state.mode === 'dash-charge') {
    // Phase 1: brief crouch ignition before blasting off (or rocket-jumping)
    state.vx = 0;
    if (state.modeTimer <= 0) {
      if (state.pendingJump) {
        const jump = state.pendingJump;
        jumpTo(jump.x, jump.bottom, { rocket: jump.rocket });
        return;
      }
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

    const hitLeft = state.x <= bounds.min;
    const hitRight = state.x >= bounds.max;
    const edgeDir = hitLeft ? -1 : hitRight ? 1 : 0;

    if (edgeDir && !bounds.onPlatform && hasDisplayOn(edgeDir)) {
      // Zoom straight onto the neighbouring display.
      state.x = hitLeft ? bounds.min : bounds.max;
      if (!state.isCrossingDisplay) {
        requestCrossDisplay(edgeDir);
      }
    } else if (edgeDir || state.modeTimer <= 0) {
      if (hitLeft) {
        state.x = bounds.min;
        state.facing = 1;
      } else if (hitRight) {
        state.x = bounds.max;
        state.facing = -1;
      }
      setMode('dash-skid', BEHAVIOR.dashSkidSeconds);
      spawnDustBurst(state.x + PET_WIDTH / 2, state.y + PET_HEIGHT, 5);
    }
  } else if (state.mode === 'dash-skid') {
    // Phase 3: braking skid deceleration with foot dust
    state.vx *= Math.max(0, 1 - dt * 11);
    state.x = clamp(state.x + state.vx * dt, bounds.min, bounds.max);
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
  } else if (state.modeTimer <= 0) {
    chooseNextBehavior();
  }
}

/** Touchdown on the floor (platform = null) or on a window's top edge. */
function land(platform) {
  const landedFromParachute = state.isParachuting;
  const landedFromFlip = state.isFlipping || Math.abs(state.flipAngleDeg) > 10;

  state.y = platform ? platform.y - PET_HEIGHT : getGroundY();
  state.platformId = platform ? platform.id : null;
  state.platformWx = platform ? platform.wx : 0;
  state.ignorePlatformId = null;
  state.vy = 0;
  state.vx = 0;
  state.isGrounded = true;
  state.isParachuting = false;
  state.pendingParachute = false;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.isRocketJump = false;
  state.noAirFriction = false;
  state.landingSquashTimer = BEHAVIOR.landingSquashSeconds;

  const centerX = state.x + PET_WIDTH / 2;
  const feetY = state.y + PET_HEIGHT;
  if (landedFromParachute) {
    state.parachuteFoldTimer = BEHAVIOR.parachuteFoldSeconds;
    spawnDustBurst(centerX, feetY, 3);
  } else if (landedFromFlip) {
    state.cheerTimer = 0.3;
    spawnSparkleBurst(centerX, state.y + PET_HEIGHT / 2, 5);
    spawnDustBurst(centerX, feetY, 4);
  } else {
    spawnDustBurst(centerX, feetY, 4);
  }
}

function updateAirborne(dt) {
  const minX = getMinX();
  const maxX = getMaxX();
  const groundY = getGroundY();
  const prevBottom = state.y + PET_HEIGHT;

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
      Math.cos(state.parachuteTime * PHYSICS.parachuteSwayFrequency) * PHYSICS.parachuteSwayAmplitude;

    state.x = clamp(state.x + (state.vx + swayVx) * dt, minX, maxX);
    state.vx *= Math.max(0, 1 - dt * 3.5);
    state.y += state.vy * dt;
  } else {
    // Ballistic arc with gravity and wall bounce.
    state.vy += PHYSICS.gravity * dt;
    state.x += state.vx * dt;
    state.y += state.vy * dt;
    if (!state.noAirFriction) {
      state.vx *= Math.max(0, 1 - PHYSICS.airHorizontalFriction * dt);
    }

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

    // Booster exhaust while rocketing upward.
    if (state.isRocketJump && state.vy < 0) {
      state.smokeAcc += dt;
      while (state.smokeAcc >= 0.03) {
        state.smokeAcc -= 0.03;
        for (const side of [6, PET_WIDTH - 6]) {
          spawnSquareParticle(
            state.x + side + randomRange(-3, 3),
            state.y + PET_HEIGHT + 4,
            randomRange(-20, 20),
            randomRange(60, 120),
            1,
            randomRange(0.25, 0.45),
            Math.random() < 0.5 ? PALETTE.smokeLight : PALETTE.smokeMid
          );
        }
      }
    }
  }

  // Landing on a window top edge or the floor (only while falling).
  if (state.vy > 0) {
    const nextBottom = state.y + PET_HEIGHT;
    const platform = findLanding(prevBottom, nextBottom, petCenterX(), state.ignorePlatformId);
    if (platform) {
      land(platform);
      return;
    }
  }
  if (state.y >= groundY) {
    land(null);
  }
}

/**
 * Steps the simulation by dt seconds.
 */
export function updatePhysics(dt) {
  tickTimers(dt);

  // While held by the cursor, position comes straight from pointer events.
  if (state.isDragging) {
    return;
  }

  if (state.isGrounded) {
    updateGrounded(dt);
  } else {
    updateAirborne(dt);
  }
}

/** The main process moved the window to a neighbouring display: enter from its edge. */
export function arriveFromDisplay(dir) {
  state.isCrossingDisplay = false;
  state.platformId = null;
  state.x = dir > 0 ? getMinX() : getMaxX();
  if (state.isGrounded) {
    state.y = getGroundY();
  }
}
