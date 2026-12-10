# Benchmark example-2026-12-10

Model x-ai/grok-4.7. Rendering: firefox 155.0. LPIPS: skipped: lpips unavailable: ModuleNotFoundError.

| input | format | source | output (gzip) | bpp | saved | SSIM | PSNR dB | LPIPS | gen s | tokens in/out | cost USD | render ms | FLOPs (est.) | H100 Wh (est.) | CPU Wh (est.) | phone mJ original / vector (est.) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rose-kimi.png | svg | 468.4 KB png 512x512 | 6504 B (1818 B) | 0.056 | 99.6 % | 0.660 | 15.7 | - | 25 | 1749 / 3005 | 0.0198 | 12.7 | 9.5e+14 | 0.623 | 24.6 | 694 / 79 |
| rose-kimi.png | jsc | 468.4 KB png 512x512 | 5571 B (2012 B) | 0.061 | 99.6 % | 0.624 | 16.8 | - | 130 | 2155 / 10919 | 0.0681 | 8.3 | 2.6e+15 | 1.714 | 67.8 | 694 / 53 |
| sunflower-astra.webp | svg | 22.8 KB webp 512x512 | 5404 B (1296 B) | 0.040 | 94.5 % | 0.695 | 14.4 | - | 15 | 1749 / 2122 | 0.0145 | 19.4 | 7.7e+14 | 0.507 | 20.1 | 34 / 118 |
| sunflower-astra.webp | jsc | 22.8 KB webp 512x512 | 5249 B (1753 B) | 0.053 | 92.5 % | 0.697 | 15.3 | - | 163 | 2155 / 14384 | 0.0889 | 20.9 | 3.3e+15 | 2.168 | 85.8 | 34 / 128 |
| earthrise-nasa.jpg | svg | 18.3 KB jpeg 512x512 | 3130 B (1081 B) | 0.033 | 94.2 % | render failed | - | - | 17 | 1749 / 1772 | 0.0124 | - | 7.0e+14 | 0.462 | 18.3 | - |
| earthrise-nasa.jpg | jsc | 18.3 KB jpeg 512x512 | 4205 B (1522 B) | 0.046 | 91.9 % | 0.816 | 17.5 | - | 89 | 2155 / 7327 | 0.0465 | 3.6 | 1.9e+15 | 1.243 | 49.2 | 27 / 24 |
| yellow-flowers-pd.jpg | svg | 84.2 KB jpeg 384x512 | 6550 B (2083 B) | 0.085 | 97.6 % | 0.133 | 11.8 | - | 43 | 1685 / 4421 | 0.0282 | 15.5 | 1.2e+15 | 0.800 | 31.7 | 125 / 96 |
| yellow-flowers-pd.jpg | jsc | 84.2 KB jpeg 384x512 | 6198 B (2244 B) | 0.091 | 97.4 % | 0.153 | 13.2 | - | 54 | 2091 / 5073 | 0.0329 | 6.9 | 1.4e+15 | 0.939 | 37.1 | 125 / 44 |

Total: 0.31129 USD, 15488 prompt tokens, 49023 completion tokens.

Render failed for earthrise-nasa_svg: page.evaluate: image failed: <local URL> (the output is kept in gen/ as written by the model).

Render ms is the mean of the warm renders in the headless browser named above (decode and draw at the source size). bpp and saved use the gzip size of the output (what a server would send) against the source file as stored. SSIM is luma SSIM (11x11 Gaussian, sigma 1.5); PSNR over RGB; LPIPS (AlexNet) only when python, lpips and torch are installed; lower LPIPS is better.
FLOPs, Wh and phone mJ are ESTIMATES from the assumptions in bench/estimates.mjs (1.0e+11 active parameters is a placeholder; H100 700 W at 30 % utilisation; CPU Intel Core Ultra 7 165H (Dell laptop class) 28 W; LTE 10 Mbps, tail excluded: about 12585 mJ extra per download either way). Phone vector = LTE download of the gzip output + render time x 3 x 2 W.

Side-by-sides in this folder were re-encoded from PNG to JPEG (ffmpeg -q:v 4) to keep the repository light; a new run writes PNGs.
