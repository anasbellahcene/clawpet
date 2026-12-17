// Static configuration: sprite grid, palette, glyph bitmaps and tuning values.
// Nothing in here mutates at runtime.

// Crisp pixel-art scale (1 logical pixel = 5 CSS pixels). Overall pet size is
// controlled from the main process through the window zoom factor instead, so
// every physics constant below stays tuned in "normal size" CSS pixels.
export const PIXEL_SIZE = 5;

// Logical character grid (14x8) inside an expanded sprite canvas (28x26)
// leaving generous room for parachute, sunglasses drop, boosters, and flames.
export const CHAR_GRID_W = 14;
export const CHAR_GRID_H = 8;
export const CANVAS_GRID_W = 28;
export const CANVAS_GRID_H = 26;
export const CHAR_ORIGIN_X = 7;
export const CHAR_ORIGIN_Y = 15;

export const PET_WIDTH = CHAR_GRID_W * PIXEL_SIZE; // 70px
export const PET_HEIGHT = CHAR_GRID_H * PIXEL_SIZE; // 40px
export const FLOOR_PADDING = 6;
export const EDGE_PADDING = 18;
export const HIT_PADDING = 6;

// Cohesive flat pixel-art palette
export const PALETTE = {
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

// Crisp pixel-art bitmaps for floating FX particles
export const GLYPHS = {
  heart: ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'],
  note: ['..XXX', '..X..', '..X..', 'XXX..', 'XXX..'],
  zzz: ['XXXX', '..X.', '.X..', 'XXXX'],
  sparkle: ['.X.', 'XXX', '.X.'],
  bang: ['X', 'X', 'X', '.', 'X'],
};

// Physics and timing configuration
export const PHYSICS = {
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

export const BEHAVIOR = {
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

export const BLINK = {
  minIntervalMs: 2100,
  maxIntervalMs: 5200,
  durationMs: 115,
  doubleBlinkChance: 0.2,
  doubleBlinkGapMs: 125,
};

// Tamagotchi-style needs, all on a 0-100 scale where 100 is best.
export const NEEDS = {
  lowThreshold: 30,
  satietyDecayPerHour: 30,
  energyDecayPerHour: 22,
  energySleepGainPerMinute: 55,
  happinessDecayPerHour: 18,
  hungryHappinessDecayPerHour: 25,
  // While the app is closed needs still drift, but never below this floor.
  offlineFloor: 25,
  maxOfflineHours: 12,
  pettingHappiness: 12,
  trickHappiness: 2,
  trickEnergyCost: 1.5,
};

// Multi-colour pixel food sprites: each char maps to a colour in `colors`.
export const FOODS = {
  cookie: {
    satiety: 20,
    happiness: 8,
    energy: 0,
    colors: { C: '#C98A4B', d: '#5B3A1E' },
    rows: ['.CCCC.', 'CCdCCC', 'CCCCdC', 'CdCCCC', 'CCCdCC', '.CCCC.'],
  },
  fish: {
    satiety: 35,
    happiness: 4,
    energy: 0,
    colors: { F: '#7FB3D5', e: '#181514', T: '#5D8FB5' },
    rows: ['...FF...', '.FFFFF.T', 'FFeFFFTT', '.FFFFF.T', '...FF...'],
  },
  apple: {
    satiety: 25,
    happiness: 3,
    energy: 6,
    colors: { R: '#E2483D', h: '#FF9A8F', s: '#4E7D2F' },
    rows: ['..s..', '.RRR.', 'RRRRR', 'RhRRR', 'RRRRR', '.RRR.'],
  },
};
export const FOOD_PIXEL = 4;

// Thought bubbles shown only when a need runs low.
export const NEED_BUBBLES = {
  hungry: { glyph: ['..X..', '.XXX.', 'XXXXX', 'XXXXX', '.XXX.'], color: '#E2483D' }, // apple
  tired: { glyph: ['XXXX', '..X.', '.X..', 'XXXX'], color: '#B9C4D6' }, // drowsy z
  sad: { glyph: ['.X.X.', 'XX.XX', 'XXX.X', '.X.X.', '..X..'], color: '#B07A88' }, // broken heart
};
