/* Image quality metrics in plain JavaScript (UMD, no dependencies): PSNR and SSIM on RGBA pixel arrays.
 * Used by bench/render.html in the browser and by the Node tests. Pixels are compared after flattening on white.
 *   psnr(a, b)  -> dB over R, G and B (Infinity for identical images)
 *   ssim(a, b, w, h) -> mean SSIM of the luma channel, Gaussian window 11x11, sigma 1.5, K1 0.01, K2 0.03
 *                       (Wang et al. 2004, the usual reference settings), 1 for identical images
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BenchMetrics = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function psnr(a, b) {
    if (a.length !== b.length) throw new Error("size mismatch");
    let se = 0, n = 0;
    for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; n++; }
    const mse = se / n;
    return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
  }

  function luma(p, w, h) {
    const y = new Float64Array(w * h);
    for (let i = 0, j = 0; j < y.length; i += 4, j++) y[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    return y;
  }

  function blur(src, w, h, k) {
    const r = (k.length - 1) / 2, tmp = new Float64Array(w * h), out = new Float64Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, ws = 0;
      for (let i = -r; i <= r; i++) { const xx = x + i; if (xx < 0 || xx >= w) continue; s += src[y * w + xx] * k[i + r]; ws += k[i + r]; }
      tmp[y * w + x] = s / ws;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, ws = 0;
      for (let i = -r; i <= r; i++) { const yy = y + i; if (yy < 0 || yy >= h) continue; s += tmp[yy * w + x] * k[i + r]; ws += k[i + r]; }
      out[y * w + x] = s / ws;
    }
    return out;
  }

  function ssim(a, b, w, h) {
    if (a.length !== b.length || a.length !== w * h * 4) throw new Error("size mismatch");
    const k = [];
    for (let i = -5; i <= 5; i++) k.push(Math.exp(-(i * i) / (2 * 1.5 * 1.5)));
    const x = luma(a, w, h), y = luma(b, w, h), n = w * h;
    const xx = new Float64Array(n), yy = new Float64Array(n), xy = new Float64Array(n);
    for (let i = 0; i < n; i++) { xx[i] = x[i] * x[i]; yy[i] = y[i] * y[i]; xy[i] = x[i] * y[i]; }
    const mx = blur(x, w, h, k), my = blur(y, w, h, k), sxx = blur(xx, w, h, k), syy = blur(yy, w, h, k), sxy = blur(xy, w, h, k);
    const C1 = (0.01 * 255) ** 2, C2 = (0.03 * 255) ** 2;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const vx = sxx[i] - mx[i] * mx[i], vy = syy[i] - my[i] * my[i], cxy = sxy[i] - mx[i] * my[i];
      s += ((2 * mx[i] * my[i] + C1) * (2 * cxy + C2)) / ((mx[i] * mx[i] + my[i] * my[i] + C1) * (vx + vy + C2));
    }
    return s / n;
  }

  return { psnr, ssim };
});
