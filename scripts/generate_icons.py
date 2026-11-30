#!/usr/bin/env python3
"""Generate crisp, deterministic multi-platform application icons for SeqAnalyst.

Outputs into assets/icons/:
  - icon.png (512x512 RGBA PNG for Linux / Electron window)
  - icon-256.png (256x256 RGBA PNG)
  - icon.ico (multi-size Windows ICO: 16, 24, 32, 48, 64, 128, 256)
  - icon.icns (macOS ICNS)
"""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw


def draw_icon(size: int = 1024) -> Image.Image:
    # Supersample 2x for crisp anti-aliased edges
    ss = size * 2
    img = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    margin = int(ss * 0.06)
    radius = int(ss * 0.20)
    box = [margin, margin, ss - margin, ss - margin]

    # Deep scientific navy badge background with subtle vertical gradient
    badge = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    badge_draw = ImageDraw.Draw(badge)
    for y in range(margin, ss - margin):
        t = (y - margin) / max(1, (ss - 2 * margin))
        r = int(24 + 18 * t)
        g = int(38 + 24 * t)
        b = int(72 + 34 * t)
        badge_draw.line([(margin, y), (ss - margin, y)], fill=(r, g, b, 255))

    mask = Image.new("L", (ss, ss), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle(box, radius=radius, fill=255)
    img.paste(badge, (0, 0), mask)

    # Crisp subtle cyan-slate inner border
    border_w = max(2, int(ss * 0.012))
    draw.rounded_rectangle(
        [margin + border_w // 2, margin + border_w // 2, ss - margin - border_w // 2, ss - margin - border_w // 2],
        radius=radius,
        outline=(77, 187, 213, 120),
        width=border_w,
    )

    # Open-L scientific axes (theme_pubr style)
    ax_left = int(ss * 0.22)
    ax_right = int(ss * 0.80)
    ax_top = int(ss * 0.22)
    ax_bottom = int(ss * 0.77)
    ax_w = max(3, int(ss * 0.016))
    ax_color = (243, 244, 246, 235)
    draw.line([(ax_left, ax_top), (ax_left, ax_bottom), (ax_right, ax_bottom)], fill=ax_color, width=ax_w, joint="curve")

    # Subtle vertical dashed zero line
    mid_x = (ax_left + ax_right) // 2 + int(ss * 0.015)
    dash_w = max(2, int(ss * 0.008))
    for y in range(ax_top + int(ss * 0.03), ax_bottom - int(ss * 0.02), int(ss * 0.045)):
        draw.line([(mid_x, y), (mid_x, min(ax_bottom - int(ss * 0.02), y + int(ss * 0.022)))], fill=(145, 209, 194, 150), width=dash_w)

    # Enrichment / helix-inspired smooth curve in emerald-mint
    curve_pts: list[tuple[float, float]] = []
    steps = 60
    for i in range(steps + 1):
        u = i / steps
        x = ax_left + int(ss * 0.03) + u * (ax_right - ax_left - int(ss * 0.05))
        # GSEA mountain peak skewed left-center
        peak = math.exp(-((u - 0.34) ** 2) / 0.045) * 0.32 - math.exp(-((u - 0.75) ** 2) / 0.06) * 0.08
        y = ax_bottom - int(ss * 0.14) - peak * (ax_bottom - ax_top)
        curve_pts.append((x, y))
    draw.line(curve_pts, fill=(0, 160, 135, 235), width=max(4, int(ss * 0.018)), joint="curve")

    # Volcano scatter points (NPG palette: Down #4DBBD5, NS #C9CCD1, Up #E64B35)
    points = [
        # NS base cluster
        (0.45, 0.70, 0.018, (201, 204, 209, 210)),
        (0.50, 0.68, 0.020, (201, 204, 209, 220)),
        (0.55, 0.71, 0.017, (201, 204, 209, 210)),
        (0.48, 0.63, 0.018, (201, 204, 209, 210)),
        (0.54, 0.64, 0.019, (201, 204, 209, 210)),
        (0.42, 0.66, 0.016, (201, 204, 209, 195)),
        (0.58, 0.67, 0.016, (201, 204, 209, 195)),
        # Down-regulated (NPG Cyan)
        (0.35, 0.56, 0.024, (77, 187, 213, 255)),
        (0.30, 0.45, 0.027, (77, 187, 213, 255)),
        (0.37, 0.49, 0.022, (77, 187, 213, 255)),
        (0.27, 0.34, 0.030, (77, 187, 213, 255)),
        (0.33, 0.38, 0.024, (77, 187, 213, 255)),
        # Up-regulated (NPG Coral-Red)
        (0.66, 0.54, 0.025, (230, 75, 53, 255)),
        (0.71, 0.43, 0.028, (230, 75, 53, 255)),
        (0.64, 0.46, 0.022, (230, 75, 53, 255)),
        (0.74, 0.30, 0.032, (230, 75, 53, 255)),
        (0.68, 0.35, 0.025, (230, 75, 53, 255)),
    ]

    for px, py, pr, col in points:
        cx = int(ss * px)
        cy = int(ss * py)
        rad = int(ss * pr)
        # subtle dark halo
        halo = rad + max(2, int(ss * 0.005))
        draw.ellipse([cx - halo, cy - halo, cx + halo, cy + halo], fill=(24, 38, 72, 200))
        draw.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=col)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    out_dir = repo_root / "assets" / "icons"
    out_dir.mkdir(parents=True, exist_ok=True)

    base_1024 = draw_icon(1024)
    icon_512 = base_1024.resize((512, 512), Image.Resampling.LANCZOS)
    icon_256 = base_1024.resize((256, 256), Image.Resampling.LANCZOS)

    icon_512.save(out_dir / "icon.png", format="PNG")
    icon_256.save(out_dir / "icon-256.png", format="PNG")

    ico_sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    base_1024.save(out_dir / "icon.ico", format="ICO", sizes=ico_sizes)
    base_1024.save(out_dir / "icon.icns", format="ICNS")

    print(f"Generated icons in {out_dir}:")
    for p in sorted(out_dir.iterdir()):
        print(f"  {p.name}: {p.stat().st_size} bytes")


if __name__ == "__main__":
    main()
