// Tiny persistent settings store (JSON in the user's app-data folder).
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const SIZE_ZOOM = {
  small: 0.8,
  normal: 1,
  large: 1.4,
  huge: 1.8,
};

const DEFAULTS = {
  walkingPaused: false,
  size: 'normal',
  positionRatio: 0.74,
  climbWindows: true,
  displayId: null,
  needs: null, // { satiety, energy, happiness, savedAt }
};

const NEED_KEYS = ['satiety', 'energy', 'happiness'];

function sanitizeNeeds(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const clean = {};
  for (const key of NEED_KEYS) {
    if (!Number.isFinite(raw[key])) {
      return null;
    }
    clean[key] = Math.min(100, Math.max(0, raw[key]));
  }
  clean.savedAt = Number.isFinite(raw.savedAt) ? raw.savedAt : Date.now();
  return clean;
}

let current = { ...DEFAULTS };
let filePath = null;
let writeTimer = null;
const listeners = new Set();

/** Keeps only known keys with valid values, so a hand-edited file can't break the app. */
function sanitize(raw) {
  const clean = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') {
    return clean;
  }
  if (typeof raw.walkingPaused === 'boolean') {
    clean.walkingPaused = raw.walkingPaused;
  }
  if (Object.hasOwn(SIZE_ZOOM, raw.size)) {
    clean.size = raw.size;
  }
  if (Number.isFinite(raw.positionRatio)) {
    clean.positionRatio = Math.min(1, Math.max(0, raw.positionRatio));
  }
  if (typeof raw.climbWindows === 'boolean') {
    clean.climbWindows = raw.climbWindows;
  }
  if (Number.isFinite(raw.displayId)) {
    clean.displayId = raw.displayId;
  }
  clean.needs = sanitizeNeeds(raw.needs);
  return clean;
}

function load() {
  filePath = path.join(app.getPath('userData'), 'settings.json');
  try {
    current = sanitize(JSON.parse(fs.readFileSync(filePath, 'utf8')));
  } catch {
    current = { ...DEFAULTS };
  }
  return current;
}

/** Atomic write (temp file + rename) so a crash never leaves a half-written file. */
function flush() {
  clearTimeout(writeTimer);
  writeTimer = null;
  if (!filePath) {
    return;
  }
  try {
    const tmp = `${filePath}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(current, null, 2));
    fs.renameSync(tmp, filePath);
  } catch (error) {
    console.error('[clawpet] Could not save settings:', error);
  }
}

function get() {
  return { ...current };
}

/**
 * Merges a partial update. Listeners are notified unless `silent` is set
 * (used for high-frequency values like position that nobody reacts to).
 */
function update(partial, { silent = false } = {}) {
  current = sanitize({ ...current, ...partial });
  clearTimeout(writeTimer);
  writeTimer = setTimeout(flush, 500);
  if (!silent) {
    for (const listener of listeners) {
      listener(get());
    }
  }
}

function onChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function zoomFor(size) {
  return SIZE_ZOOM[size] ?? 1;
}

module.exports = { load, get, update, flush, onChange, zoomFor, SIZES: Object.keys(SIZE_ZOOM) };
