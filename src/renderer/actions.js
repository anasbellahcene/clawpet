// Mode switching, one-shot tricks (jump, backflip, parachute, dash...),
// the autonomous behavior picker and the blink scheduler.
import { BEHAVIOR, BLINK, PALETTE, PET_HEIGHT, PET_WIDTH, PHYSICS } from './config.js';
import { spawnDustBurst, spawnGlyphParticle } from './particles.js';
import { clamp, getGroundY, getMaxX, getMinX, randomRange, state } from './state.js';

function randomIdleSeconds() {
  return randomRange(BEHAVIOR.minIdleSeconds, BEHAVIOR.maxIdleSeconds);
}

export function setMode(nextMode, durationSeconds) {
  state.mode = nextMode;
  state.modeTimer = durationSeconds;
  state.modeElapsed = 0;
  state.fxAcc = 0;
  state.smokeAcc = 0;
  state.stepDustAcc = 0;
}

/** Cancels parachute and backflip visuals (used before most tricks). */
function clearAirTricks() {
  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
}

/** Snaps the pet to the floor and stops it, for in-place animations. */
function plantOnGround() {
  state.isGrounded = true;
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
}

export function wakeFromSleep() {
  if (state.mode !== 'sleeping') {
    return;
  }

  setMode('idle', randomIdleSeconds());
  state.vy = -310;
  state.isGrounded = false;
  state.cheerTimer = 0.25;

  spawnGlyphParticle('bang', state.x + PET_WIDTH / 2 - 2, state.y - 18, 0, -26, 4, 0.55, PALETTE.bang);
}

/**
 * Places ClawPet on the floor at a horizontal ratio (0 = left, 1 = right).
 */
export function resetPosition(xRatio = 0.74) {
  const minX = getMinX();
  const maxX = getMaxX();
  state.x = clamp(minX + (maxX - minX) * xRatio, minX, maxX);
  state.y = getGroundY();
  state.vx = 0;
  state.vy = 0;
  state.facing = 1;
  state.isGrounded = true;
  clearAirTricks();
  state.landingSquashTimer = 0;
  state.cheerTimer = 0;
  setMode('idle', randomIdleSeconds());
}

/**
 * Cheerful click jump with raised arms.
 */
export function triggerJump() {
  if (state.isDragging) {
    return;
  }

  if (state.mode === 'sleeping') {
    wakeFromSleep();
    return;
  }

  setMode('idle', randomIdleSeconds());
  clearAirTricks();
  state.cheerTimer = BEHAVIOR.cheerSeconds;
  state.vy = PHYSICS.jumpVelocity;
  state.isGrounded = false;

  spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 4);
}

/**
 * 360-degree mid-air pixel backflip with landing sparkles.
 */
export function triggerBackflip() {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomIdleSeconds());
  clearAirTricks();
  state.isFlipping = true;
  state.vy = PHYSICS.flipJumpVelocity;
  state.vx = state.facing * 95;
  state.isGrounded = false;

  spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 5);
}

/**
 * Launches ClawPet high and deploys the striped orange-and-white parachute.
 * With fromCurrentPosition the chute opens immediately (e.g. dropped from a drag).
 */
export function triggerParachuteDrop(fromCurrentPosition = false) {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomIdleSeconds());
  clearAirTricks();
  state.isGrounded = false;

  if (fromCurrentPosition) {
    state.isParachuting = true;
    state.parachuteTime = 0;
    state.vy = Math.min(state.vy, PHYSICS.parachuteMaxFallSpeed * 0.45);
  } else {
    state.vx = 0;
    state.pendingParachute = true;
    state.vy = PHYSICS.parachuteLaunchVelocity;
    spawnDustBurst(state.x + PET_WIDTH / 2, getGroundY() + PET_HEIGHT, 6);
  }
}

/**
 * Starts the 3-phase rocket dash: charge-up -> high-speed smoke dash -> skid stop.
 */
export function triggerRocketDash(forcedDirection = null) {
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

  clearAirTricks();
  plantOnGround();

  setMode('dash-charge', BEHAVIOR.dashChargeSeconds);
  spawnDustBurst(state.x + PET_WIDTH / 2, state.y + PET_HEIGHT, 3);
}

/** Joyful 4-beat pixel dance with floating musical notes. */
export function triggerDance() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  setMode('dancing', randomRange(BEHAVIOR.minDanceSeconds, BEHAVIOR.maxDanceSeconds));
}

/** Drops cool pixel sunglasses from above onto ClawPet's face. */
export function triggerSunglasses() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  setMode('sunglasses', BEHAVIOR.sunglassesSeconds);
}

/** Cozy nap with floating pixel Zzz. */
export function triggerSleep() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  setMode('sleeping', randomRange(BEHAVIOR.minSleepSeconds, BEHAVIOR.maxSleepSeconds));
}

/** Happy blushing petting reaction with floating pixel hearts. */
export function triggerPetted() {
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

export function setWalkingPaused(paused) {
  if (state.isWalkingPaused === paused) {
    return;
  }
  state.isWalkingPaused = paused;
  if (paused) {
    setMode('idle', BEHAVIOR.maxIdleSeconds);
    state.vx = 0;
  } else {
    state.modeTimer = 0.5;
  }
}

/**
 * Autonomous behavior selector: blends walking, napping, dancing, sunglasses,
 * rocket dashes, and backflips organically.
 */
export function chooseNextBehavior() {
  if (state.isWalkingPaused) {
    setMode('idle', BEHAVIOR.maxIdleSeconds);
    return;
  }

  if (state.mode !== 'idle') {
    setMode('idle', randomIdleSeconds());
    return;
  }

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
}

/**
 * Random eye blinking scheduler with occasional double-blink.
 */
export function scheduleNextBlink() {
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
