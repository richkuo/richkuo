---
name: unblur
description: Sharpen a blurry photo without inventing detail. Works out whether the blur is soft, out of focus or motion, then reverses it with deconvolution (numpy and Pillow only, no AI model or API key). Use when the user asks to unblur, deblur, sharpen or fix a blurry, out-of-focus or shaky image.
---

# /unblur

Reverse the blur in a photo, and be honest about what can't come back.

**Install in Claude Code:**

```sh
mkdir -p ~/.claude/skills/unblur && curl -fsSL https://www.richkuo.com/unblur.md -o ~/.claude/skills/unblur/SKILL.md
```

Then run `/unblur photo.jpg`. Any other agent that can run Python and look at images can follow the steps below.

## Rules

1. **Never change the original.** Write a new file next to it. The script refuses to overwrite its input.
2. **Never invent detail without a yes.** This method only uses what is in the photo. AI restorers (Real-ESRGAN, GFPGAN, image-generation models) make up plausible detail, so faces can turn into someone else and text can turn into different text. Use one only if the user agrees after hearing that, and label the result "AI-restored".
3. **Never use a result as proof** of who someone is or what a plate, document, medical scan or screenshot says, with this method or any other.
4. **Say when it didn't work.** A sharper-looking photo full of halos is worse than the original.

## Steps

### 1. Look at the photo

Open it and zoom in on small bright points and hard edges. Pick the blur type:

| What you see | Type | `--kind` | `--size` means |
|---|---|---|---|
| Points became round discs, edges have an even, wide ramp | Out of focus | `disk` | disc radius in pixels |
| Points became short streaks, edges are smeared one way only | Motion or camera shake | `motion` | streak length in pixels |
| Everything is a little soft, no discs or streaks | Soft | `gaussian` | blur sigma in pixels |

Stop and tell the user if:

- **The photo is already sharp.** Deblurring it only adds halos.
- **It is just small or blocky.** Low resolution and heavy JPEG compression aren't blur, and this won't fix them.
- **The blur is wider than the detail they want back**, such as text smeared into a grey bar. That detail is gone. Ask for the original file, another frame or a new shot.

If only part of the photo is blurry, or parts are blurry in different ways, tune for the part the user cares about and tell them the rest may get worse.

### 2. Save the script

Save the code under [The script](#the-script) as `unblur.py` in a temporary folder. It needs Python 3.9 or newer with `numpy` and `pillow`. If they are missing, install them in a virtual environment. Pillow can't open iPhone HEIC files, so convert those to PNG first (on a Mac: `sips -s format png photo.heic --out photo.png`).

### 3. Compare settings

Never guess one setting. `sweep` tries several on a small crop and puts them side by side with the original:

```sh
# out of focus or soft: compare sizes
python3 unblur.py sweep photo.jpg --kind disk --size 2,3,4,5,6,8 --crop 800,600,400,300

# motion: find the direction first, then the length
python3 unblur.py sweep photo.jpg --kind motion --size 12 --angle 0,30,60,90,120,150
python3 unblur.py sweep photo.jpg --kind motion --size 6,9,12,15,18 --angle 30
```

Without `--crop` it uses the middle 400 x 400 pixels. Choose a crop with hard edges and fine detail. Angles run counter-clockwise from horizontal.

Open the sheet (`photo-sweep.png`) and choose by eye:

- **Too small:** still soft.
- **Right:** edges are crisp and flat areas stay flat.
- **Too big:** dark or bright outlines, ripples or double edges. Go back one step.

If two look equally good, take the smaller. Then sweep once more with finer steps around your pick.

### 4. Apply it to the whole photo

```sh
python3 unblur.py apply photo.jpg --kind disk --size 4
```

This writes `photo-unblurred.png`. Adjust only if you need to:

- **Grainy result:** raise `--smooth` from 0.005 to 0.02, or lower `--steps` to 10.
- **Clean photo, still a little soft:** raise `--steps` to 40.

### 5. Check and report

Look at the original and the result side by side at full size. If the result has halos or ripples, or isn't clearly better, go back to step 3 or say it can't be fixed. Then tell the user, in a few lines:

- where the new file is, and that the original is unchanged
- the blur type and settings you used
- what got clearer and what is still not readable

Don't describe faces or text as recovered unless you can actually read them in the result.

## What to expect

- **Mild blur, a few pixels wide:** clearly better. On six test pictures blurred on purpose (5 to 25 pixels wide, with noise and JPEG compression), the right settings brought every one closer to its sharp original, by 1.4 to 2.9 dB PSNR.
- **Heavy blur:** cleaner outlines, but fine detail stays gone and halos show up.
- **Severe smear:** no real gain. A real photo of a clock, smeared sideways far enough to hide its face, stayed unreadable at every setting tried.
- **Speed:** about 40 seconds for a 12-megapixel photo on 4 CPU cores. A sweep on a small crop takes a few seconds.

## The script

```python
#!/usr/bin/env python3
"""Deblur a photo by reversing a known blur shape. Needs only numpy and Pillow."""
import argparse
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageOps


def to_linear(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def to_srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def make_kernel(kind, size, angle):
    """The blur shape: gaussian = soft, disk = out of focus, motion = camera shake."""
    half = int(np.ceil(size * 3 if kind == "gaussian" else size)) + 1
    over = 8  # draw at 8x, then shrink, so fractional sizes work
    n = (2 * half + 1) * over
    axis = (np.arange(n) - (n - 1) / 2) / over
    x, y = np.meshgrid(axis, axis)
    if kind == "gaussian":
        k = np.exp(-(x**2 + y**2) / (2 * size**2))
    elif kind == "disk":
        k = (x**2 + y**2 <= size**2).astype(float)
    else:
        a = np.deg2rad(angle)
        along, across = x * np.cos(a) - y * np.sin(a), x * np.sin(a) + y * np.cos(a)
        k = ((abs(along) <= size / 2) & (abs(across) <= 0.5)).astype(float)
    k = k.reshape(2 * half + 1, over, 2 * half + 1, over).sum(axis=(1, 3))
    return k / k.sum()


def fast_len(n):
    while True:
        m = n
        for p in (2, 3, 5):
            while m % p == 0:
                m //= p
        if m == 1:
            return n
        n += 1


def deconvolve(channel, kernel, steps, smooth):
    """Richardson-Lucy deconvolution with total-variation smoothing against noise."""
    h, w = channel.shape
    pad = kernel.shape[0]
    H, W = fast_len(h + 2 * pad), fast_len(w + 2 * pad)
    img = np.pad(channel, ((pad, H - h - pad), (pad, W - w - pad)), mode="symmetric")
    img = np.maximum(img, 1e-4)
    k = np.zeros((H, W), dtype=np.float32)
    k[: kernel.shape[0], : kernel.shape[1]] = kernel
    k = np.roll(k, (-(kernel.shape[0] // 2),) * 2, axis=(0, 1))
    K = np.fft.rfft2(k)
    conv = lambda a, F: np.fft.irfft2(np.fft.rfft2(a) * F, s=(H, W))
    est = img.copy()
    for _ in range(steps):
        ratio = img / np.maximum(conv(est, K), 1e-4)
        update = conv(ratio, np.conj(K))
        if smooth:
            gy, gx = np.diff(est, axis=0, append=est[-1:]), np.diff(est, axis=1, append=est[:, -1:])
            norm = np.sqrt(gx**2 + gy**2 + 1e-6)
            gy, gx = gy / norm, gx / norm
            div = np.diff(gy, axis=0, prepend=0) + np.diff(gx, axis=1, prepend=0)
            update = update / np.maximum(1 - smooth * div, 0.1)
        est = np.maximum(est * update, 1e-4)
    return est[pad : pad + h, pad : pad + w]


def unblur(rgb, a, size, angle):
    """rgb is an H x W x 3 float array, 0..1, sRGB."""
    lin = to_linear(rgb)
    k = make_kernel(a.kind, size, angle)
    with ThreadPoolExecutor(3) as pool:
        out = pool.map(lambda c: deconvolve(lin[..., c], k, a.steps, a.smooth), range(3))
        return to_srgb(np.dstack(list(out)))


def numbers(text):
    return [float(v) for v in text.split(",")]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["sweep", "apply"])
    p.add_argument("image", type=Path)
    p.add_argument("--kind", choices=["gaussian", "disk", "motion"], required=True)
    p.add_argument("--size", type=numbers, required=True, help="pixels: gaussian sigma, disk radius or motion length; sweep takes a comma list")
    p.add_argument("--angle", type=numbers, default=[0.0], help="motion only: degrees, 0 = horizontal, counter-clockwise; sweep takes a comma list")
    p.add_argument("--steps", type=int, default=20)
    p.add_argument("--smooth", type=float, default=0.005, help="raise for noisy photos")
    p.add_argument("--crop", type=numbers, help="sweep only: x,y,width,height in pixels")
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    if min(a.size) <= 0:
        sys.exit("--size must be above 0")

    src = Image.open(a.image)
    icc = src.info.get("icc_profile")
    src = ImageOps.exif_transpose(src)
    alpha = src.convert("RGBA").getchannel("A") if src.mode in ("RGBA", "LA", "PA") or "transparency" in src.info else None
    src = src.convert("RGB")

    out = a.out or a.image.with_name(f"{a.image.stem}-{'sweep' if a.mode == 'sweep' else 'unblurred'}.png")
    if out.resolve() == a.image.resolve():
        sys.exit("Refusing to overwrite the original. Pick another --out.")

    if a.mode == "apply":
        if len(a.size) > 1 or len(a.angle) > 1:
            sys.exit("apply takes one --size and one --angle")
        arr = np.asarray(src, dtype=np.float32) / 255
        res = Image.fromarray(np.round(unblur(arr, a, a.size[0], a.angle[0]) * 255).astype(np.uint8))
        if alpha:
            res.putalpha(alpha)
        res.save(out, icc_profile=icc)
    else:
        if a.crop:
            x, y, w, h = (int(v) for v in a.crop)
            w, h = min(w, src.width - x), min(h, src.height - y)
            if min(x, y) < 0 or min(w, h) <= 0:
                sys.exit(f"--crop is outside the {src.width} x {src.height} image")
        else:
            w, h = min(400, src.width), min(400, src.height)
            x, y = (src.width - w) // 2, (src.height - h) // 2
        crop = src.crop((x, y, x + w, y + h))
        arr = np.asarray(crop, dtype=np.float32) / 255
        tiles = [("original", crop)]
        for s in a.size:
            for g in a.angle if a.kind == "motion" else [0.0]:
                label = f"{a.kind} {s:g}" + (f" @ {g:g} deg" if a.kind == "motion" else "")
                tiles.append((label, Image.fromarray(np.round(unblur(arr, a, s, g) * 255).astype(np.uint8))))
        cols = min(3, len(tiles))
        rows = -(-len(tiles) // cols)
        sheet = Image.new("RGB", (cols * (w + 8), rows * (h + 28)), "white")
        draw = ImageDraw.Draw(sheet)
        for i, (label, tile) in enumerate(tiles):
            left, top = (i % cols) * (w + 8), (i // cols) * (h + 28)
            draw.text((left + 4, top + 6), label, fill="black")
            sheet.paste(tile, (left, top + 24))
        sheet.save(out)
    print(out)


if __name__ == "__main__":
    main()
```
