// Generates ClawPet's pixel-art app and tray icons as PNGs (no dependencies).
// Run with: npm run icons
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const BODY = [0xd9, 0x77, 0x57, 0xff];
const EYE = [0x18, 0x15, 0x14, 0xff];

// 16x16 front-facing ClawPet: B = body, E = eye.
const SPRITE = [
  '................',
  '................',
  '................',
  '................',
  '...BBBBBBBBBB...',
  '...BBBBBBBBBB...',
  '.BBBBEBBBBEBBBB.',
  '.BBBBEBBBBEBBBB.',
  '...BBBBBBBBBB...',
  '...BBBBBBBBBB...',
  '....B.B..B.B....',
  '....B.B..B.B....',
  '................',
  '................',
  '................',
  '................',
];

const COLORS = { B: BODY, E: EYE };

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Nearest-neighbour upscale of the 16x16 sprite into an RGBA PNG. */
function renderPng(size) {
  const scale = size / SPRITE.length;
  const rowBytes = size * 4 + 1;
  const raw = Buffer.alloc(rowBytes * size);

  for (let y = 0; y < size; y += 1) {
    raw[y * rowBytes] = 0; // filter: none
    const line = SPRITE[Math.floor(y / scale)];
    for (let x = 0; x < size; x += 1) {
      const color = COLORS[line[Math.floor(x / scale)]];
      if (color) {
        raw.set(color, y * rowBytes + 1 + x * 4);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

const outputs = {
  'icon.png': 256,
  'tray.png': 16,
  'tray@2x.png': 32,
};

for (const [name, size] of Object.entries(outputs)) {
  fs.writeFileSync(path.join(outDir, name), renderPng(size));
  console.log(`wrote assets/${name} (${size}x${size})`);
}
