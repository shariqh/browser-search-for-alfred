import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

// Reads an 8-bit RGBA, non-interlaced PNG into rows of RGBA bytes.
function readPng(file) {
  const buf = readFileSync(new URL(file, import.meta.url));
  let pos = 8;
  let width, height, colorType, bitDepth, interlace;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === "IDAT") {
      idat.push(data);
    }
    pos += 12 + len;
  }
  assert.equal(bitDepth, 8, `${file} is 8-bit`);
  assert.equal(colorType, 6, `${file} is RGBA`);
  assert.equal(interlace, 0, `${file} is not interlaced`);
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const rows = [];
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? line[i - 4] : 0;
      const b = prev[i];
      const c = i >= 4 ? prev[i - 4] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = (line[i] + add) & 0xff;
    }
    rows.push(line);
    prev = line;
  }
  const alpha = (x, y) => rows[y][x * 4 + 3];
  return { width, height, alpha };
}

const icons = [
  ["../../workflow/icon.png", 512],
  ["../../addon/icons/icon-96.png", 96],
  ["../../addon/icons/icon-48.png", 48],
];

for (const [file, size] of icons) {
  test(`${file} has clear corners around an opaque tile`, () => {
    const { width, height, alpha } = readPng(file);
    assert.equal(width, size);
    assert.equal(height, size);
    const last = size - 1;
    for (const [x, y] of [[0, 0], [last, 0], [0, last], [last, last]]) {
      assert.equal(alpha(x, y), 0, `corner ${x},${y} is transparent`);
    }
    const mid = Math.floor(size / 2);
    assert.equal(alpha(mid, mid), 255, "centre is opaque");
    // The tile is inset by 32/512 of the size; just inside that edge is solid.
    const edge = Math.ceil((40 / 512) * size);
    assert.equal(alpha(mid, edge), 255, "top of the tile is opaque");
    assert.equal(alpha(edge, mid), 255, "left of the tile is opaque");
  });
}
