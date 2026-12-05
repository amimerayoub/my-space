#!/usr/bin/env python3
"""Cut the 3D glass icon pack out of its studio background.

Each source is a 1024x1024 render of one object on a flat stage: near-black for
the dark set, near-white for the light set. A colour key would erase the glass
itself (the dark bodies are as black as their stage, the light ones as white as
theirs), so the mask is topological instead: label the pixels close to the stage
colour and keep only the regions that touch the border. Anything the border
cannot reach is object.

What is left outside the object differs per set:
  * dark  — a real light bloom. It is keyed by luminance and un-premultiplied, so
            it stays a glow instead of turning into a grey halo on a new background.
  * light — a cast shadow, which belongs to the stage, not the icon. Dropped.

Output: one square, alpha-padded PNG per source, object centred at `--fill` of
the canvas, so every icon in the set has the same optical size in the Dock.

  python scripts/extract_icons.py --src <pack> --out public/icons/glass
"""
import argparse
import os
import sys

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

STAGE_GAP = 4  # how far a pixel must be from the stage colour to count as object


def stage_mask(rgb: np.ndarray, thresh: int) -> np.ndarray | None:
    """True where a pixel belongs to the background, or None if no object was found.

    The object is the largest region that differs from the stage colour without
    touching the border, closed and hole-filled. A white-on-white render has a
    1px ghost of an edge, so any reachability flood leaks into it; the closing
    bridges that ghost and the hole-fill restores the body it surrounds.
    Regions still attached to the border are the bloom and the vignette, not art.
    """
    h, w = rgb.shape[:2]
    key = 0 if rgb[0, 0].max() < 128 else 255
    dist = np.abs(rgb.astype(np.int16) - key).max(axis=-1)
    obj = ndimage.binary_closing(dist > thresh, np.ones((3, 3), int), iterations=2)
    labels, count = ndimage.label(obj, structure=np.ones((3, 3), int))
    if not count:
        return None
    areas = np.bincount(labels.ravel())
    areas[0] = 0
    areas[np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]]))] = 0
    for idx in np.argsort(areas)[::-1]:
        if areas[idx] < 0.002 * h * w:
            break
        body = ndimage.binary_fill_holes(
            ndimage.binary_closing(labels == idx, np.ones((5, 5), int))
        )
        if not 0.03 <= body.mean() <= 0.62:
            continue
        ys, xs = np.nonzero(body)
        if not 0.2 < xs.mean() / w < 0.8 or not 0.2 < ys.mean() / h < 0.8:
            continue
        return ~body
    return None


def cut(img: Image.Image, *, thresh: int = 0) -> Image.Image:
    """Return RGBA with the stage removed. `thresh` 0 tries the pack's working range."""
    obs = np.asarray(img.convert("RGB")).astype(np.float64)
    rgb = np.asarray(img.convert("RGB"))
    key = 0.0 if rgb[0, 0].max() < 128 else 255.0
    stage = None
    for t in (thresh,) if thresh else (6, 8, 10, 14):
        stage = stage_mask(rgb, t)
        if stage is not None and stage.mean() < 0.97:
            break
    if stage is None:
        raise SystemExit(f"no object found in {img.filename or '<memory>'}")

    alpha = np.where(stage, 0.0, 255.0)
    colour = obs.copy()

    if key == 0:
        # Keep the bloom: pixels the eye reads as light rather than as the black stage.
        lum = obs.max(axis=-1)
        glow = np.clip((lum - STAGE_GAP - 2.0) * (255.0 / 26.0), 0, 255)
        soft = stage & (glow > 0)
        alpha[soft] = glow[soft]
        a = np.maximum(glow[soft], 8.0) / 255.0
        colour[soft] = np.clip(obs[soft] / a[:, None], 0, 255)

    out = np.dstack([np.clip(colour, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(out, "RGBA")


def square(img: Image.Image, size: int, fill: float, feather: float) -> Image.Image:
    """Centre the artwork on a `size` square canvas at `fill` of its width."""
    bbox = img.getbbox()
    if not bbox:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))
    art = img.crop(bbox)
    scale = (size * fill) / max(art.size)
    art = art.resize(
        (max(1, round(art.width * scale)), max(1, round(art.height * scale))),
        Image.LANCZOS,
    )
    # The mask edge is 1px hard and reads as a cut-out sticker; blur it away.
    alpha = art.split()[3].filter(ImageFilter.GaussianBlur(feather))
    art = Image.merge("RGBA", (*art.convert("RGB").split(), alpha))
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(art, ((size - art.width) // 2, (size - art.height) // 2), art)
    return canvas


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", type=int, default=512)
    ap.add_argument("--fill", type=float, default=0.86)
    ap.add_argument("--feather", type=float, default=1.1)
    ap.add_argument("--only", default=None, help="substring filter, for a dry run")
    ap.add_argument("--proof", default=None, help="write a contact sheet over grey here")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    tiles = []
    for name in sorted(os.listdir(args.src)):
        if not name.lower().endswith((".jpg", ".jpeg", ".png")):
            continue
        if args.only and args.only not in name:
            continue
        img = Image.open(os.path.join(args.src, name))
        is_dark = img.convert("RGB").getpixel((0, 0))[0] < 128
        out = square(cut(img), args.size, args.fill, args.feather)
        stem = os.path.splitext(name)[0]
        out.save(os.path.join(args.out, f"{stem}.png"), optimize=True)
        print(f"{'dark ' if is_dark else 'light'} {stem}.png")
        tiles.append((stem, out))

    if args.proof and tiles:
        cols = 4
        cell = 200
        rows = (len(tiles) + cols - 1) // cols
        sheet = Image.new("RGBA", (cols * cell, rows * cell), (124, 128, 136, 255))
        for i, (_, tile) in enumerate(tiles):
            t = tile.resize((cell - 16, cell - 16), Image.LANCZOS)
            sheet.paste(t, ((i % cols) * cell + 8, (i // cols) * cell + 8), t)
        sheet.convert("RGB").save(args.proof)
        print("proof:", args.proof)
    return 0


if __name__ == "__main__":
    sys.exit(main())
