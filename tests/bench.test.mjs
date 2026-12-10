import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { imageInfo, canvasFor } from "../skills/svg-open-drawer-live/scripts/image-info.mjs";
import { ASSUMPTIONS, generationFlops, joulesForFlops, lteDownloadJoules, lteFixedJoules, phoneRenderJoules, toWh } from "../bench/estimates.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { psnr, ssim } = createRequire(import.meta.url)(path.join(here, "..", "bench", "metrics.js"));

function img(w, h, f) { const a = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, [r, g, b] = f(x, y); a[i] = r; a[i + 1] = g; a[i + 2] = b; a[i + 3] = 255; } return a; }

test("PSNR and SSIM: identical images are perfect, noise and shifts score lower", () => {
  const w = 48, h = 32, a = img(w, h, (x, y) => [x * 5, y * 7, (x + y) * 3]);
  assert.equal(psnr(a, a), Infinity);
  assert.ok(Math.abs(ssim(a, a, w, h) - 1) < 1e-9);
  let seed = 1; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const noisy = img(w, h, (x, y) => [x * 5 + rnd() * 40 - 20, y * 7 + rnd() * 40 - 20, (x + y) * 3]);
  const flat = img(w, h, () => [128, 128, 128]);
  assert.ok(psnr(a, noisy) > psnr(a, flat));
  assert.ok(ssim(a, noisy, w, h) < 1 && ssim(a, noisy, w, h) > ssim(a, flat, w, h));
  assert.throws(() => psnr(a, flat.slice(4)));
});

test("PSNR matches the textbook value for a constant error", () => {
  const w = 4, h = 4, a = img(w, h, () => [100, 100, 100]), b = img(w, h, () => [110, 110, 110]);
  assert.ok(Math.abs(psnr(a, b) - 10 * Math.log10((255 * 255) / 100)) < 1e-9);
});

test("generation FLOPs follow 2 x params x tokens and energy scales with them", () => {
  assert.equal(generationFlops(1000, 9000, 1e11), 2e15);
  const j = joulesForFlops(2e15, ASSUMPTIONS.h100);
  assert.ok(Math.abs(j - (2e15 / (989e12 * 0.3)) * 700) < 1e-6);
  assert.ok(joulesForFlops(2e15, ASSUMPTIONS.cpu) > j * 10, "a laptop CPU is far less efficient per FLOP");
  assert.equal(toWh(3600), 1);
});

test("LTE download energy uses the Huang et al. 2012 model and grows with size", () => {
  const one = lteDownloadJoules(1e6); // 8 Mbit at 10 Mbps = 0.8 s at (51.97 * 10 + 1288.04) mW
  assert.ok(Math.abs(one - 0.8 * 1.80774) < 1e-9);
  assert.ok(lteDownloadJoules(2e6) > one);
  assert.ok(lteFixedJoules() > 12 && lteFixedJoules() < 13);
  assert.ok(Math.abs(phoneRenderJoules(10) - 0.01 * 3 * 2) < 1e-12);
});

test("imageInfo reads PNG, JPEG and WebP headers", () => {
  const png = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png); png.writeUInt32BE(640, 16); png.writeUInt32BE(480, 20);
  assert.deepEqual(imageInfo(png), { mime: "image/png", w: 640, h: 480 });
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageInfo(jpg), { mime: "image/jpeg", w: 600, h: 300 });
  const webp = Buffer.alloc(32); webp.write("RIFF", 0, "latin1"); webp.write("WEBPVP8X", 8, "latin1"); webp.writeUIntLE(511, 24, 3); webp.writeUIntLE(383, 27, 3);
  assert.deepEqual(imageInfo(webp), { mime: "image/webp", w: 512, h: 384 });
  assert.equal(imageInfo(Buffer.from("GIF89a" + " ".repeat(40))), null);
  assert.deepEqual(canvasFor(1920, 1080), { w: 512, h: 288 });
  assert.deepEqual(canvasFor(300, 600), { w: 256, h: 512 });
});
