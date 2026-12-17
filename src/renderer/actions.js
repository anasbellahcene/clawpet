// Mode switching, one-shot tricks (jump, backflip, parachute, dash...),
// targeted jumps onto windows, food seeking, the autonomous behavior picker
// and the blink scheduler.
import { BEHAVIOR, BLINK, FOODS, NEEDS, PALETTE, PET_HEIGHT, PET_WIDTH, PHYSICS } from './config.js';
import { getFood, nearestLandedFood, removeFood } from './food.js';
import { changeNeed, isSad, isTired, needs } from './needs.js';
import { spawnDustBurst, spawnGlyphParticle, spawnSquareParticle } from './particles.js';
import { clamp, getGroundY, getMaxX, getMinX, pointer, randomRange, state } from './state.js';
import { findSupport, getSurfaceY, petCenterX, pickClimbTarget, surfaceBelow } from './world.js';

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

/** Cancels parachute, backflip and targeted-jump state (used before most tricks). */
function clearAirTricks() {
  state.isParachuting = false;
  state.pendingParachute = false;
  state.parachuteFoldTimer = 0;
  state.isFlipping = false;
  state.flipAngleDeg = 0;
  state.isRocketJump = false;
  state.noAirFriction = false;
  state.pendingJump = null;
}

/**
 * Puts the pet in the air. With ignoreCurrent it won't land back on the
 * window it is leaving (used when deliberately jumping down).
 */
function leaveSurface(ignoreCurrent = false) {
  state.ignorePlatformId = ignoreCurrent ? state.platformId : null;
  state.platformId = null;
  state.isGrounded = false;
}

/** Snaps the pet onto its current surface and stops it, for in-place animations. */
function plantOnGround() {
  if (!state.isGrounded) {
    state.platformId = null;
  }
  state.isGrounded = true;
  state.y = getSurfaceY();
  state.vx = 0;
  state.vy = 0;
  state.isParachuting = false;
  state.parachuteFoldTimer = 0;
}

function feetDust(count) {
  spawnDustBurst(state.x + PET_WIDTH / 2, state.y + PET_HEIGHT, count);
}

function spendTrick() {
  changeNeed('energy', -NEEDS.trickEnergyCost);
  changeNeed('happiness', NEEDS.trickHappiness);
}

export function wakeFromSleep() {
  if (state.mode !== 'sleeping') {
    return;
  }

  setMode('idle', randomIdleSeconds());
  state.vy = -310;
  leaveSurface(false);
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
  state.platformId = null;
  clearAirTricks();
  state.landingSquashTimer = 0;
  state.cheerTimer = 0;
  setMode('idle', randomIdleSeconds());
}

/** Cheerful click jump with raised arms. */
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
  if (state.isGrounded) {
    feetDust(4);
  }
  leaveSurface(false);
}

/** 360-degree mid-air pixel backflip with landing sparkles. */
export function triggerBackflip() {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomIdleSeconds());
  clearAirTricks();
  state.isFlipping = true;
  state.vy = PHYSICS.flipJumpVelocity;
  state.vx = state.facing * 95;
  if (state.isGrounded) {
    feetDust(5);
  }
  leaveSurface(false);
  spendTrick();
}

/**
 * Launches ClawPet high and deploys the striped parachute.
 * With fromCurrentPosition the chute opens immediately (e.g. dropped from a drag).
 */
export function triggerParachuteDrop(fromCurrentPosition = false) {
  if (state.isDragging) {
    return;
  }

  setMode('idle', randomIdleSeconds());
  clearAirTricks();

  if (fromCurrentPosition) {
    leaveSurface(false);
    state.isParachuting = true;
    state.parachuteTime = 0;
    state.vy = Math.min(state.vy, PHYSICS.parachuteMaxFallSpeed * 0.45);
  } else {
    if (state.isGrounded) {
      feetDust(6);
    }
    leaveSurface(false);
    state.vx = 0;
    state.pendingParachute = true;
    state.vy = PHYSICS.parachuteLaunchVelocity;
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
  feetDust(3);
  spendTrick();
}

/** Joyful 4-beat pixel dance with floating musical notes. */
export function triggerDance() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  setMode('dancing', randomRange(BEHAVIOR.minDanceSeconds, BEHAVIOR.maxDanceSeconds));
  spendTrick();
}

/** Drops cool pixel sunglasses from above onto ClawPet's face. */
export function triggerSunglasses() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  setMode('sunglasses', BEHAVIOR.sunglassesSeconds);
}

/** Nap with floating Zzz. A tired pet sleeps until it is rested. */
export function triggerSleep() {
  if (state.isDragging) {
    return;
  }
  plantOnGround();
  const duration =
    needs.energy < 60 ? 90 : randomRange(BEHAVIOR.minSleepSeconds, BEHAVIOR.maxSleepSeconds);
  setMode('sleeping', duration);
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
  changeNeed('happiness', NEEDS.pettingHappiness);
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
 * Ballistic jump that lands with the pet's centre at targetX and its feet at
 * targetBottom. Rocket jumps show boosters on the way up.
 */
export function jumpTo(targetX, targetBottom, { rocket = false, ignoreCurrent = false } = {}) {
  const g = PHYSICS.gravity;
  const petBottom = state.y + PET_HEIGHT;
  const apexBottom = Math.min(petBottom, targetBottom) - (rocket ? 45 : 35);
  const tUp = Math.sqrt((2 * (petBottom - apexBottom)) / g);
  const tDown = Math.sqrt((2 * (targetBottom - apexBottom)) / g);

  clearAirTricks();
  setMode('idle', randomIdleSeconds());
  state.vy = -g * tUp;
  state.vx = (targetX - petCenterX()) / (tUp + tDown);
  state.facing = state.vx >= 0 ? 1 : -1;
  state.noAirFriction = true;
  state.isRocketJump = rocket;
  feetDust(rocket ? 5 : 3);
  leaveSurface(ignoreCurrent);
}

/** Charges up, then rocket-jumps onto a window above. */
function startClimb(target) {
  clearAirTricks();
  plantOnGround();
  state.facing = target.x >= petCenterX() ? 1 : -1;
  state.pendingJump = { ...target, rocket: true };
  setMode('dash-charge', BEHAVIOR.dashChargeSeconds * 1.8);
  spendTrick();
}

/**
 * Leaves the current window in direction `dir`: a small hop down, or a
 * parachute ride when the drop is high.
 */
export function hopOff(dir) {
  const landX = clamp(petCenterX() + dir * (PET_WIDTH + 30), PET_WIDTH / 2, window.innerWidth - PET_WIDTH / 2);
  const below = surfaceBelow(landX, state.y + PET_HEIGHT + 4);
  const drop = below.bottom - (state.y + PET_HEIGHT);

  if (drop > 220 && Math.random() < 0.6) {
    clearAirTricks();
    setMode('idle', randomIdleSeconds());
    state.facing = dir;
    state.vx = dir * 150;
    state.vy = -230;
    state.pendingParachute = true;
    leaveSurface(true);
  } else {
    jumpTo(landX, below.bottom, { ignoreCurrent: true });
  }
}

function startDescend() {
  const support = findSupport(state.platformId, petCenterX());
  if (!support) {
    return;
  }
  const cx = petCenterX();
  hopOff(cx - support.x1 < support.x2 - cx ? -1 : 1);
}

function startWalk() {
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
}

function isCursorNearby() {
  if (!pointer.active) {
    return false;
  }
  return Math.abs(pointer.x - petCenterX()) < 500 && pointer.y > state.y - 260;
}

/** Curious trot toward the mouse cursor. */
export function startChase() {
  setMode('chasing', randomRange(3, 5));
}

/** Startled hop when the cursor whooshes past. */
export function startle() {
  if (state.mode === 'sleeping') {
    wakeFromSleep();
    return;
  }
  setMode('idle', randomIdleSeconds());
  clearAirTricks();
  state.vy = -280;
  state.vx = 0;
  leaveSurface(false);
  spawnGlyphParticle('bang', state.x + PET_WIDTH / 2 - 2, state.y - 18, 0, -30, 4, 0.6, PALETTE.bang);
}

/** Heads for the nearest landed snack. Returns false when there is none. */
export function startSeekingFood() {
  const food = nearestLandedFood();
  if (!food) {
    return false;
  }
  state.targetFoodId = food.id;
  setMode('seeking', 15);
  return true;
}

export function startEating(food) {
  state.facing = food.x >= petCenterX() ? 1 : -1;
  state.vx = 0;
  setMode('eating', 1.5);
}

/** Called when the eating animation ends: the snack is gone, needs go up. */
export function finishEating() {
  const food = getFood(state.targetFoodId);
  state.targetFoodId = null;
  if (food) {
    const def = FOODS[food.kind];
    removeFood(food.id);
    changeNeed('satiety', def.satiety);
    changeNeed('happiness', def.happiness);
    changeNeed('energy', def.energy);
    spawnGlyphParticle('heart', petCenterX() - 8, state.y - 10, 0, -40, 3, 0.9, PALETTE.heart, 12);
  }
  state.cheerTimer = 0.3;
  setMode('idle', randomIdleSeconds());
}

/** Crumbs flying out while chewing. */
export function spawnCrumbs() {
  const food = getFood(state.targetFoodId);
  const color = food ? Object.values(FOODS[food.kind].colors)[0] : PALETTE.smokeMid;
  const mouthX = petCenterX() + state.facing * 16;
  spawnSquareParticle(mouthX, state.y + 22, state.facing * randomRange(20, 60), -randomRange(30, 70), 0.8, 0.4, color);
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
 * Autonomous behavior selector. Each option has a weight shaped by the pet's
 * needs (a tired pet naps more, a sad one dances less) and surroundings
 * (cursor nearby, windows to climb).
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

  if (startSeekingFood()) {
    return;
  }

  const tired = isTired();
  const sad = isSad();
  const options = [];
  const add = (weight, run) => {
    if (weight > 0) options.push([weight, run]);
  };

  add(44, startWalk);
  add(tired ? 3 : 16, () => triggerRocketDash());
  add(tired ? 60 : 12, triggerSleep);
  add(sad ? 3 : 11, triggerDance);
  add(9, triggerSunglasses);
  add(tired ? 1 : 6, triggerBackflip);
  if (isCursorNearby()) {
    add(18, startChase);
  }
  if (!tired) {
    const target = pickClimbTarget();
    if (target) add(14, () => startClimb(target));
  }
  if (state.platformId != null) {
    add(16, startDescend);
  }

  let roll = Math.random() * options.reduce((sum, [w]) => sum + w, 0);
  for (const [weight, run] of options) {
    roll -= weight;
    if (roll <= 0) {
      run();
      return;
    }
  }
  startWalk();
}

/** Random eye blinking scheduler with occasional double-blink. */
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
