#!/usr/bin/env node
// Makes simple placeholder icons ("WT" on a dark square) for the desktop app and the phone home screen.
// Replace build/icon.png and the app/icon-*.png files with the real logo later (same sizes), no need to run this again.
"use strict";
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = path.join(__dirname, "..");

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) { const [r, g, b, a] = pixel(x, y); const o = y * (size * 4 + 1) + 1 + x * 4; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a; }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const FONT = {
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".###."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
};
function icon(size, textShare) {
  const text = ["W", "T"], cols = 11, rows = 7;
  const s = Math.max(1, Math.floor((size * textShare) / cols));
  const ox = Math.floor((size - cols * s) / 2), oy = Math.floor((size - rows * s) / 2);
  return png(size, (x, y) => {
    const gx = Math.floor((x - ox) / s), gy = Math.floor((y - oy) / s);
    if (gy >= 0 && gy < rows && gx >= 0 && gx < cols && gx !== 5) {
      const letter = FONT[text[gx < 5 ? 0 : 1]], col = gx < 5 ? gx : gx - 6;
      if (letter[gy][col] === "#") return [255, 255, 255, 255];
    }
    return [17, 17, 17, 255];
  });
}
const out = [
  ["build/icon.png", 512, 0.55], ["app/icon-512.png", 512, 0.55], ["app/icon-192.png", 192, 0.55],
  ["app/apple-touch-icon.png", 180, 0.55], ["app/icon-maskable-512.png", 512, 0.42],
];
for (const [f, size, share] of out) { fs.writeFileSync(path.join(ROOT, f), icon(size, share)); console.log("wrote " + f); }
