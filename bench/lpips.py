#!/usr/bin/env python3
"""Optional LPIPS helper for bench.mjs.

Usage: python bench/lpips.py <reference.png> <reconstruction.png>
Prints one JSON line: {"lpips": <float>, "net": "alex"} or {"error": "..."} (exit code 3 when lpips/torch are missing).
Install (CPU is enough): pip install lpips torch torchvision pillow
LPIPS: Zhang et al., "The Unreasonable Effectiveness of Deep Features as a Perceptual Metric", CVPR 2018.
Lower is better (0 = identical).
"""
import json
import sys


def main():
    if len(sys.argv) != 3:
        print(json.dumps({"error": "usage: lpips.py <reference.png> <reconstruction.png>"}))
        return 2
    try:
        import lpips  # noqa: F401
        import torch
        from PIL import Image
        import numpy as np
    except Exception as e:  # missing optional dependencies
        print(json.dumps({"error": "lpips unavailable: %s" % e.__class__.__name__}))
        return 3

    def load(p, size=None):
        im = Image.open(p).convert("RGB")
        if size and im.size != size:
            im = im.resize(size, Image.BICUBIC)
        a = np.asarray(im).astype("float32") / 127.5 - 1.0
        return torch.from_numpy(a).permute(2, 0, 1).unsqueeze(0), im.size

    ref, size = load(sys.argv[1])
    rec, _ = load(sys.argv[2], size)
    net = lpips.LPIPS(net="alex", verbose=False)
    with torch.no_grad():
        d = float(net(ref, rec).item())
    print(json.dumps({"lpips": round(d, 4), "net": "alex"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
