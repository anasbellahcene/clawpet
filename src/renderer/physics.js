// Per-frame simulation: grounded behaviors (walk, dash phases, mode FX)
// and airborne motion (ballistic arcs, backflip spin, parachute sway).
import { BEHAVIOR, PALETTE, PET_HEIGHT, PET_WIDTH, PHYSICS } from './config.js';
import { chooseNextBehavior, setMode } from './actions.js';
import {
  spawnDashSmoke,
  spawnDustBurst,
  spawnGlyphParticle,
  spawnSparkleBurst,
  spawnSquareParticle,
} from './particles.js';
import { clamp, getGroundY, getMaxX, getMinX, randomRange, state } from './state.js';

// Modes that run to completion even while autonomous walking is paused.
const FIXED_ACTION_MODES = new Set([
  'dash-charge',
  'dashing',
  'dash-skid',
  'dancing',
  'sunglasses',
  'petted',
  'sleeping',
]);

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
  if (state.petRubResetTimer > 0) {
    state.petRubResetTimer -= dt;
    if (state.petRubResetTimer <= 0) {
      state.petRubCount = 0;
      state.petRubLastDir = 0;
    }
  }
}

/** Emits mode-specific floating pixel FX (Zzz, musical notes, hearts, sparkles). */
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
  }
}

function updateGrounded(dt, minX, maxX) {
  state.y = getGroundY();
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

  emitModeFx(dt);

  if (state.isWalkingPaused && !FIXED_ACTION_MODES.has(state.mode)) {
    state.mode = 'idle';
    state.vx = 0;
    return;
  }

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

function updateAirborne(dt, minX, maxX, groundY) {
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

    const centerX = state.x + PET_WIDTH / 2;
    if (landedFromParachute) {
      state.parachuteFoldTimer = BEHAVIOR.parachuteFoldSeconds;
      spawnDustBurst(centerX, groundY + PET_HEIGHT, 3);
    } else if (landedFromFlip) {
      state.cheerTimer = 0.3;
      spawnSparkleBurst(centerX, groundY + PET_HEIGHT / 2, 5);
      spawnDustBurst(centerX, groundY + PET_HEIGHT, 4);
    } else {
      spawnDustBurst(centerX, groundY + PET_HEIGHT, 4);
    }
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

  const minX = getMinX();
  const maxX = getMaxX();
  const groundY = getGroundY();

  if (state.isGrounded) {
    updateGrounded(dt, minX, maxX);
  } else {
    updateAirborne(dt, minX, maxX, groundY);
  }
}
