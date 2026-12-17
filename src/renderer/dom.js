// DOM and canvas references plus canvas sizing.
import {
  CANVAS_GRID_H,
  CANVAS_GRID_W,
  CHAR_GRID_H,
  CHAR_GRID_W,
  CHAR_ORIGIN_X,
  CHAR_ORIGIN_Y,
  PET_HEIGHT,
  PET_WIDTH,
  PIXEL_SIZE,
} from './config.js';

export const petEl = document.getElementById('pet');
export const petCanvas = document.getElementById('pet-canvas');
export const petCtx = petCanvas.getContext('2d');
export const fxCanvas = document.getElementById('fx-canvas');
export const fxCtx = fxCanvas.getContext('2d');

/**
 * Configures sprite and FX canvases for razor-sharp pixel-art rendering.
 */
export function setupCanvases() {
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

export function resizeFxCanvas() {
  fxCanvas.width = window.innerWidth;
  fxCanvas.height = window.innerHeight;
  fxCtx.imageSmoothingEnabled = false;
}
