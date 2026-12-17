// Pixel particles (dust, rocket smoke, hearts, notes, Zzz, sparkles, !)
// simulated in CSS pixels and drawn on the fullscreen FX canvas.
import { GLYPHS, PALETTE, PET_HEIGHT, PET_WIDTH, PIXEL_SIZE } from './config.js';
import { fxCanvas, fxCtx } from './dom.js';
import { clamp, randomRange, state } from './state.js';

const particles = [];

export function spawnSquareParticle(x, y, vx, vy, sizeUnits, lifeSeconds, color) {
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

export function spawnGlyphParticle(glyphName, x, y, vx, vy, pixelScale, lifeSeconds, color, sway = 0) {
  particles.push({
    kind: 'glyph',
    glyph: Array.isArray(glyphName) ? glyphName : GLYPHS[glyphName],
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

export function spawnDustBurst(centerX, bottomY, count = 4) {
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

export function spawnSparkleBurst(centerX, centerY, count = 4) {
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

export function spawnDashSmoke() {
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

export function updateParticles(dt) {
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

// Tracks whether the FX canvas still holds pixels so we can skip redundant clears.
let fxCanvasDirty = true;

/**
 * Renders square pixel particles and bitmap glyphs on the fullscreen FX layer.
 * `overlays` draws extra layers (food, stats panel) on the same canvas.
 */
export function renderParticles(overlays = null) {
  // Clearing a fullscreen canvas every frame is the most expensive thing we
  // do; skip it entirely while nothing is (or was) on screen.
  if (particles.length === 0 && !overlays && !fxCanvasDirty) {
    return;
  }

  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  fxCanvasDirty = particles.length > 0 || Boolean(overlays);
  if (overlays) {
    overlays(fxCtx);
  }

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

/** Forces a full clear on the next frame (e.g. after the canvas was resized). */
export function markFxDirty() {
  fxCanvasDirty = true;
}
