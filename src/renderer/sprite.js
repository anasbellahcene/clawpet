// Pixel-art rendering of ClawPet and its accessories onto the sprite canvas,
// plus the DOM transform (position, tilt, backflip rotation).
import { BEHAVIOR, CHAR_ORIGIN_X, CHAR_ORIGIN_Y, PALETTE, PET_HEIGHT, PET_WIDTH, PHYSICS, PIXEL_SIZE } from './config.js';
import { petCanvas, petCtx, petEl } from './dom.js';
import { needs } from './needs.js';
import { clamp, pointer, state, WALKING_MODES } from './state.js';

const LEG_XS = [3, 5, 8, 10];

/**
 * Fills a rect in logical character-grid units (1 unit = PIXEL_SIZE CSS px).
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

function canopyStripeColor(x) {
  if (x <= 0) return PALETTE.canopyOrange;
  if (x <= 2) return PALETTE.canopyWhite;
  if (x <= 5) return PALETTE.canopyOrange;
  if (x <= 7) return PALETTE.canopyWhite;
  if (x <= 10) return PALETTE.canopyOrange;
  if (x <= 12) return PALETTE.canopyWhite;
  return PALETTE.canopyOrange;
}

/**
 * Striped orange-and-white dome parachute with progressive opening.
 */
function drawParachuteCanopy(swayOffsetPx) {
  const openProgress = clamp(state.parachuteTime / BEHAVIOR.parachuteOpenSeconds, 0, 1);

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
        fillPx(x, ry, 1, 1, canopyStripeColor(x));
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
      let color = canopyStripeColor(x);
      if (ry === -6 && (x === -2 || x === 15)) {
        color = PALETTE.canopyTrim;
      }
      fillPx(x + swayOffsetPx, ry, 1, 1, color);
    }
  }
}

/**
 * 3-stage collapsing parachute settling over ClawPet's head on landing.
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
 * Silver side rocket boosters and multi-layered flickering thruster flames.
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
 * Pixel-art sunglasses dropping onto the face with a sweeping lens glint.
 */
function drawSunglasses(eyeBaseY) {
  const dropProgress = clamp(state.modeElapsed / 0.34, 0, 1);
  // Ease-out drop from above the head down onto eye level
  const eased = 1 - Math.pow(1 - dropProgress, 3);
  const glassesY = Math.round(-8 + (eyeBaseY + 8) * eased);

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

/** Happy ^ ^ pixel eyes. */
function drawHappyEyes(baseY, shiftX = 0) {
  fillPx(3 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
  fillPx(4 + shiftX, baseY, 1, 1, PALETTE.eye);
  fillPx(5 + shiftX, baseY + 1, 1, 1, PALETTE.eye);

  fillPx(8 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
  fillPx(9 + shiftX, baseY, 1, 1, PALETTE.eye);
  fillPx(10 + shiftX, baseY + 1, 1, 1, PALETTE.eye);
}

/**
 * Eye offset (-1, 0, +1): follows motion, drag direction, or a nearby cursor when idle.
 */
function getLookOffset(isWalking, isDashing) {
  if (isWalking || isDashing) {
    return state.facing;
  }

  if (state.isDragging && Math.abs(state.dragVelocityX) > 35) {
    return Math.sign(state.dragVelocityX);
  }

  if (state.mode === 'idle' && pointer.active) {
    const dx = pointer.x - (state.x + PET_WIDTH / 2);
    const dy = pointer.y - (state.y + PET_HEIGHT / 2);
    if (Math.hypot(dx, dy) < 220) {
      if (dx < -22) return -1;
      if (dx > 22) return 1;
      return 0;
    }
  }

  return state.mode === 'idle' ? state.idleLookDir : 0;
}

function drawSleeping() {
  // Cozy sleeping loaf pose
  const sleepBreath = Math.sin(state.animTime * 1.9) > 0.35 ? 1 : 0;
  fillPx(2, 3 + sleepBreath, 10, 5 - sleepBreath, PALETTE.body);
  fillPx(0, 5 + sleepBreath, 2, 2, PALETTE.body);
  fillPx(12, 5 + sleepBreath, 2, 2, PALETTE.body);

  // Closed peaceful sleeping eyes
  fillPx(4, 5 + sleepBreath, 2, 1, PALETTE.eye);
  fillPx(8, 5 + sleepBreath, 2, 1, PALETTE.eye);

  // Tiny floor highlight swoosh beside curled body
  fillPx(-2, 7, 2, 1, PALETTE.smokeLight);
}

function drawDancing() {
  // Rhythmic 4-beat pixel dance
  const beat = Math.floor(state.animTime * 6.5) % 4;
  const grooveX = beat === 1 ? 1 : beat === 3 ? -1 : 0;
  const bounceY = beat % 2 === 1 ? -1 : 0;

  fillPx(2 + grooveX, bounceY, 10, 6, PALETTE.body);

  // Alternating party arms up/down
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
  LEG_XS.forEach((lx, i) => {
    const lifted = (i + beat) % 2 === 0;
    fillPx(lx + grooveX, 6 + bounceY, 1, lifted ? 1 : 2, PALETTE.body);
  });

  drawHappyEyes(2 + bounceY, grooveX);
}

/**
 * Renders ClawPet's current pixel-art frame onto petCanvas.
 */
function renderPetSprite() {
  petCtx.clearRect(0, 0, petCanvas.width, petCanvas.height);

  const onFloor = state.isGrounded && !state.isDragging;
  const isWalking = onFloor && WALKING_MODES.has(state.mode);
  const isEating = onFloor && state.mode === 'eating';
  const isRocketUp = !state.isGrounded && !state.isDragging && state.isRocketJump && state.vy < 0;
  const isDashCharge = onFloor && state.mode === 'dash-charge';
  const isDashing = onFloor && state.mode === 'dashing';
  const isDashSkid = onFloor && state.mode === 'dash-skid';
  const isSleeping = onFloor && state.mode === 'sleeping';
  const isDancing = onFloor && state.mode === 'dancing';
  const isSunglasses = onFloor && state.mode === 'sunglasses';
  const isPetted = onFloor && state.mode === 'petted';
  const isIdle = onFloor && state.mode === 'idle';
  const isAirborne = !state.isGrounded && !state.isDragging;
  const isSquashed = state.landingSquashTimer > 0 && state.isGrounded;
  const isArmsUp = state.isDragging || state.isParachuting || isAirborne || state.cheerTimer > 0;

  const breatheDip = isIdle && Math.sin(state.animTime * 2.4) > 0.52 ? 1 : 0;
  const lookX = getLookOffset(isWalking, isDashing);

  // 1. Parachute canopy drawn behind/above character
  if (state.isParachuting) {
    drawParachuteCanopy(Math.round(Math.sin(state.parachuteTime * PHYSICS.parachuteSwayFrequency) * 0.85));
  }

  // 2. Character pose
  if (isSleeping) {
    drawSleeping();
  } else if (isDancing) {
    drawDancing();
  } else {
    // Standard / Walking / Dash / Jump / Drag / Sunglasses / Petted body
    const dashHoverY = isDashing ? (Math.floor(state.animTime * 16) % 2 === 0 ? -1 : -2) : 0;
    const petBounceY = isPetted && Math.floor(state.animTime * 7) % 2 === 0 ? 1 : 0;
    const chompFrame = isEating ? Math.floor(state.animTime * 7) % 2 : 0;
    const squashDip = isSquashed || isDashCharge || chompFrame === 1 ? 1 : 0;
    const walkFrame = Math.floor(state.animTime * 9) % 4;
    const walkBobY = isWalking && walkFrame % 2 === 1 ? -1 : 0;

    const bodyY = breatheDip + dashHoverY + petBounceY + squashDip + walkBobY;
    const bodyH = clamp(6 - breatheDip - squashDip, 5, 6);
    fillPx(2, bodyY, 10, bodyH, PALETTE.body);

    // Arms or rocket boosters
    if (isDashing || isDashCharge || isRocketUp) {
      drawRocketBoosters(isDashCharge);
    } else if (isArmsUp) {
      fillPx(0, -1 + dashHoverY, 2, 2, PALETTE.body);
      fillPx(1, 1 + dashHoverY, 1, 1, PALETTE.body);
      fillPx(12, -1 + dashHoverY, 2, 2, PALETTE.body);
      fillPx(12, 1 + dashHoverY, 1, 1, PALETTE.body);
    } else if (isDashSkid) {
      // Arms braced forward during skid brake
      fillPx(0, 1, 2, 2, PALETTE.body);
      fillPx(12, 1, 2, 2, PALETTE.body);
    } else if (isWalking) {
      const leftSwing = walkFrame === 1 ? -1 : walkFrame === 3 ? 1 : 0;
      fillPx(0, 2 + leftSwing + walkBobY, 2, 2, PALETTE.body);
      fillPx(12, 2 - leftSwing + walkBobY, 2, 2, PALETTE.body);
    } else {
      const armY = 2 + breatheDip + petBounceY + squashDip;
      fillPx(0, armY, 2, 2, PALETTE.body);
      fillPx(12, armY, 2, 2, PALETTE.body);
    }

    // Four short bottom legs
    if (isDashing) {
      for (const lx of LEG_XS) {
        fillPx(lx, 5 + dashHoverY, 1, 1, PALETTE.body);
      }
    } else if (isWalking) {
      // 4-frame pixel gait
      LEG_XS.forEach((lx, index) => {
        const isLifted = (index + walkFrame) % 2 === 0;
        fillPx(lx, 6, 1, isLifted ? 1 : 2, PALETTE.body);
      });
    } else if (state.isDragging) {
      const wiggle = Math.floor(state.animTime * 11) % 2;
      LEG_XS.forEach((lx, index) => {
        const short = (index + wiggle) % 2 === 0;
        fillPx(lx, 6, 1, short ? 1 : 2, PALETTE.body);
      });
    } else {
      const legH = isSquashed ? 1 : 2;
      const legY = isSquashed ? 7 : 6;
      for (const lx of LEG_XS) {
        fillPx(lx, legY + dashHoverY, 1, legH, PALETTE.body);
      }
    }

    // Facial expressions
    const eyeBaseY = 2 + bodyY;

    const isCalm = isIdle || isWalking;

    if (isEating) {
      drawHappyEyes(eyeBaseY);
      if (chompFrame === 0) {
        fillPx(6, eyeBaseY + 2, 2, 1, PALETTE.eye); // open mouth
      }
    } else if (state.isParachuting || isPetted) {
      drawHappyEyes(eyeBaseY);
      if (isPetted) {
        // Rosy blush cheeks
        fillPx(3, eyeBaseY + 2, 1, 1, PALETTE.blush);
        fillPx(10, eyeBaseY + 2, 1, 1, PALETTE.blush);
      }
    } else if (isDashCharge) {
      // Determined narrowed eyes before takeoff
      fillPx(4 + state.facing, eyeBaseY + 1, 2, 1, PALETTE.eye);
      fillPx(8 + state.facing, eyeBaseY + 1, 2, 1, PALETTE.eye);
    } else if ((state.isBlinking && !isDashing && !isSunglasses) || (isCalm && needs.energy < 25)) {
      // Blink, or droopy half-closed eyes when exhausted
      fillPx(4 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
      fillPx(9 + lookX, eyeBaseY + 1, 1, 1, PALETTE.eye);
    } else {
      if (isCalm && needs.happiness < 30) {
        // Worried brows slanting up toward the middle
        fillPx(3 + lookX, eyeBaseY - 1, 1, 1, PALETTE.eye);
        fillPx(10 + lookX, eyeBaseY - 1, 1, 1, PALETTE.eye);
      }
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
 * Updates the pet's DOM transform (position + tilt/flip rotation) and redraws the sprite.
 */
export function renderPet() {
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
}
