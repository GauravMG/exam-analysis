/** Generates small demo media files (PNG figure, WAV beeps) without external assets. */
import zlib from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** Draws a figure of nested triangles; returns PNG bytes. */
export function trianglesPng(w = 360, h = 300): Buffer {
  const px = Buffer.alloc(w * h * 3, 255);
  const set = (x: number, y: number) => {
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const xx = Math.round(x) + dx;
        const yy = Math.round(y) + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) {
          const i = (yy * w + xx) * 3;
          px[i] = 29;
          px[i + 1] = 78;
          px[i + 2] = 216;
        }
      }
  };
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let s = 0; s <= steps; s++) set(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps);
  };
  // Large triangle with a median from apex and a horizontal mid-line => classic counting figure
  const A = [180, 20], B = [20, 280], C = [340, 280];
  line(A[0], A[1], B[0], B[1]);
  line(B[0], B[1], C[0], C[1]);
  line(C[0], C[1], A[0], A[1]);
  line(A[0], A[1], 180, 280); // median
  line(100, 150, 260, 150); // mid-line
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Generates a mono 16-bit WAV containing `beeps` short tones. */
export function beepsWav(beeps = 3, rate = 16000): Buffer {
  const beepSec = 0.25;
  const gapSec = 0.35;
  const total = Math.ceil((beeps * (beepSec + gapSec) + 0.3) * rate);
  const data = Buffer.alloc(total * 2);
  for (let b = 0; b < beeps; b++) {
    const start = Math.floor((0.2 + b * (beepSec + gapSec)) * rate);
    for (let i = 0; i < beepSec * rate; i++) {
      const v = Math.sin((2 * Math.PI * 880 * i) / rate) * 0.4 * 32767;
      data.writeInt16LE(Math.round(v), (start + i) * 2);
    }
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
