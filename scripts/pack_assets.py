#!/usr/bin/env python3
"""
Role 4 (Art & Assets) cutout & packing pipeline for faced-dice-rpg.

Converts pure-white-background 2D anime character standees into tightly trimmed,
anti-aliased transparent WebPs (edge flood-fill + enclosed pure-white pocket
removal + white-halo defringing) and packs all assets into
src/presentation/assets.ts as self-contained data URIs.
"""

from __future__ import annotations

import argparse
import base64
import io
from collections import deque
from pathlib import Path
from PIL import Image


def is_bg_candidate(r: int, g: int, b: int, lum_thresh: int, sat_thresh: int) -> bool:
    mx = max(r, g, b)
    mn = min(r, g, b)
    return mn >= lum_thresh and (mx - mn) <= sat_thresh


def cutout_white_bg(
    img: Image.Image,
    *,
    edge_lum: int = 236,
    edge_sat: int = 22,
    pocket_lum: int = 247,
    pocket_sat: int = 10,
    pocket_min_area: int = 60,
) -> Image.Image:
    """Remove pure-white background via border BFS + enclosed pure-white pockets + defringe."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # 1. Border-seeded BFS flood-fill for outer background
    bg = bytearray(w * h)
    q: deque[tuple[int, int]] = deque()

    def seed(x: int, y: int) -> None:
        idx = y * w + x
        if bg[idx]:
            return
        r, g, b, _ = px[x, y]
        if is_bg_candidate(r, g, b, edge_lum, edge_sat):
            bg[idx] = 1
            q.append((x, y))

    for x in range(w):
        seed(x, 0)
        seed(x, h - 1)
    for y in range(h):
        seed(0, y)
        seed(w - 1, y)

    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                idx = ny * w + nx
                if not bg[idx]:
                    r, g, b, _ = px[nx, ny]
                    if is_bg_candidate(r, g, b, edge_lum, edge_sat):
                        bg[idx] = 1
                        q.append((nx, ny))

    # 2. Enclosed pure-white background pockets (e.g. gaps between arm/torso, cape, chains)
    #    Only mark connected pure-white components that are NOT warm/shaded highlights.
    visited = bytearray(w * h)
    for y in range(1, h - 1):
        row_off = y * w
        for x in range(1, w - 1):
            idx = row_off + x
            if bg[idx] or visited[idx]:
                continue
            r, g, b, _ = px[x, y]
            if not is_bg_candidate(r, g, b, pocket_lum, pocket_sat):
                continue
            # Flood-fill this pure-white component
            comp: list[tuple[int, int]] = []
            pq: deque[tuple[int, int]] = deque([(x, y)])
            visited[idx] = 1
            while pq:
                cx, cy = pq.popleft()
                comp.append((cx, cy))
                for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                    if 0 <= nx < w and 0 <= ny < h:
                        nidx = ny * w + nx
                        if not bg[nidx] and not visited[nidx]:
                            nr, ng, nb, _ = px[nx, ny]
                            if is_bg_candidate(nr, ng, nb, pocket_lum - 6, pocket_sat + 4):
                                visited[nidx] = 1
                                pq.append((nx, ny))
            if len(comp) >= pocket_min_area:
                for cx, cy in comp:
                    bg[cy * w + cx] = 1

    # Apply hard transparency to background mask
    for y in range(h):
        row_off = y * w
        for x in range(w):
            if bg[row_off + x]:
                px[x, y] = (0, 0, 0, 0)

    # 3. 1-pixel anti-aliased edge defringe (un-premultiply white halo on boundary pixels)
    boundary: list[tuple[int, int]] = []
    for y in range(h):
        row_off = y * w
        for x in range(w):
            if bg[row_off + x]:
                continue
            # Check 8-neighborhood for background
            has_bg = False
            for dy in (-1, 0, 1):
                ny = y + dy
                if 0 <= ny < h:
                    noff = ny * w
                    for dx in (-1, 0, 1):
                        nx = x + dx
                        if 0 <= nx < w and bg[noff + nx]:
                            has_bg = True
                            break
                if has_bg:
                    break
            if has_bg:
                boundary.append((x, y))

    for x, y in boundary:
        r, g, b, _ = px[x, y]
        lum = (r + g + b) / 3.0
        sat = max(r, g, b) - min(r, g, b)
        # If this boundary pixel is bright & low-saturation (white fringe), soften & un-premultiply
        if lum > 175 and sat < 45:
            # Estimate coverage against pure white (255)
            alpha_f = max(0.0, min(1.0, (255.0 - lum) / (255.0 - 110.0)))
            a = int(round(alpha_f * 255))
            if a <= 12:
                px[x, y] = (0, 0, 0, 0)
            else:
                inv = 255.0 / a
                nr = max(0, min(255, int(round((r - (255 - a)) * inv))))
                ng = max(0, min(255, int(round((g - (255 - a)) * inv))))
                nb = max(0, min(255, int(round((b - (255 - a)) * inv))))
                px[x, y] = (nr, ng, nb, a)

    return rgba


def trim_and_resize(img: Image.Image, max_height: int, pad: int = 4) -> Image.Image:
    bbox = img.getbbox()
    if bbox:
        l, t, r, b = bbox
        l = max(0, l - pad)
        t = max(0, t - pad)
        r = min(img.width, r + pad)
        b = min(img.height, b + pad)
        img = img.crop((l, t, r, b))

    if img.height > max_height:
        scale = max_height / img.height
        new_w = max(1, int(round(img.width * scale)))
        img = img.resize((new_w, max_height), Image.Resampling.LANCZOS)
    return img


def encode_webp_data_uri(img: Image.Image, quality: int = 88) -> tuple[str, int]:
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=quality, method=6)
    raw = buf.getvalue()
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:image/webp;base64,{b64}", len(raw)


def main() -> None:
    parser = argparse.ArgumentParser(description="Cut out and pack v0.2 anime assets into assets.ts")
    parser.add_argument("--mumei", required=True, type=Path)
    parser.add_argument("--gm", required=True, type=Path)
    parser.add_argument("--lili", required=True, type=Path)
    parser.add_argument("--foreman", required=True, type=Path)
    parser.add_argument("--backdrop", required=True, type=Path)
    parser.add_argument("--out-ts", required=True, type=Path)
    parser.add_argument("--preview-out", type=Path, default=None)
    args = parser.parse_args()

    sprites: dict[str, Image.Image] = {}
    uris: dict[str, str] = {}

    specs = [
        ("mumei", args.mumei, 620, 88),
        ("gm", args.gm, 620, 88),
        ("lili", args.lili, 600, 88),
        ("foreman", args.foreman, 740, 88),
    ]

    for key, path, max_h, q in specs:
        src = Image.open(path)
        cut = cutout_white_bg(src)
        final = trim_and_resize(cut, max_height=max_h)
        sprites[key] = final
        uri, nbytes = encode_webp_data_uri(final, quality=q)
        uris[key] = uri
        print(f"[sprite] {key:8s}: {final.width}x{final.height}  {nbytes/1024:.1f} KB")

    # Backdrop: 16:9 HD WebP (no cutout)
    bg_src = Image.open(args.backdrop).convert("RGB")
    bg_final = bg_src.resize((1280, 720), Image.Resampling.LANCZOS)
    bg_uri, bg_bytes = encode_webp_data_uri(bg_final, quality=84)
    uris["backdrop"] = bg_uri
    print(f"[bg]     backdrop: {bg_final.width}x{bg_final.height}  {bg_bytes/1024:.1f} KB")

    # Write src/presentation/assets.ts
    ts_lines = [
        "// Auto-generated v0.2 2D anime art data URIs (self-contained, zero external network dependencies)",
        "export const COMIC_ASSETS = {",
        f'  mumei: "{uris["mumei"]}",',
        f'  gm: "{uris["gm"]}",',
        f'  lili: "{uris["lili"]}",',
        f'  foreman: "{uris["foreman"]}",',
        f'  backdrop: "{uris["backdrop"]}",',
        "} as const;",
        "",
    ]
    args.out_ts.write_text("\n".join(ts_lines), encoding="utf-8")
    total_kb = args.out_ts.stat().st_size / 1024
    print(f"[write]  {args.out_ts} ({total_kb:.1f} KB total)")

    # Optional visual QA stage composite (16:9 staggered P1-P5 formation)
    if args.preview_out is not None:
        stage = bg_final.convert("RGBA")

        def paste_feet(sprite: Image.Image, target_h: int, foot_x: int, foot_y: int) -> None:
            s = sprite.resize(
                (max(1, int(round(sprite.width * (target_h / sprite.height)))), target_h),
                Image.Resampling.LANCZOS,
            )
            stage.alpha_composite(s, (foot_x - s.width // 2, foot_y - s.height))

        # Rearguard (P4 upper-back, P5 lower-back — 0.85x)
        paste_feet(sprites["gm"], 270, 210, 520)
        paste_feet(sprites["lili"], 260, 225, 645)
        # Vanguard (P2 center-front — 1.0x)
        paste_feet(sprites["mumei"], 320, 420, 610)
        # Boss (Right — ~1.35x)
        paste_feet(sprites["foreman"], 440, 960, 640)

        args.preview_out.parent.mkdir(parents=True, exist_ok=True)
        stage.convert("RGB").save(args.preview_out, format="PNG")
        print(f"[preview] saved {args.preview_out}")


if __name__ == "__main__":
    main()
