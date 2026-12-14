"""
Generate a crisp multi-resolution Windows .ico file (assets/app.ico)
using pure Python (PNG-in-ICO), with zero external dependencies.
"""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    chunk = chunk_type + data
    return struct.pack(">I", len(data)) + chunk + struct.pack(">I", zlib.crc32(chunk) & 0xFFFFFFFF)


def _render_icon_rgba(size: int) -> bytes:
    """Render a modern rounded-square indigo/violet note icon with a crisp page glyph."""
    rows = []
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    radius = size * 0.22
    pad = size * 0.06
    inner_half = size / 2.0 - pad

    for y in range(size):
        row = bytearray([0])  # filter type 0
        for x in range(size):
            dx = abs(x - cx) - (inner_half - radius)
            dy = abs(y - cy) - (inner_half - radius)
            dist = math.hypot(max(dx, 0.0), max(dy, 0.0)) + min(max(dx, dy), 0.0) - radius

            if dist > 0.8:
                row.extend((0, 0, 0, 0))
                continue

            alpha = int(max(0.0, min(1.0, 0.8 - dist)) * 255)
            t = (x + y) / (2.0 * size)
            # Deep indigo (#4f46e5) -> violet (#7c3aed) gradient
            r = int(79 + (124 - 79) * t)
            g = int(70 + (58 - 70) * t)
            b = int(229 + (237 - 229) * t)

            # Draw subtle inner document/note shape
            nx = x / size
            ny = y / size
            in_doc = 0.27 <= nx <= 0.73 and 0.21 <= ny <= 0.79
            fold_cut = (nx + ny) > 1.33 and nx > 0.57 and ny < 0.37
            if in_doc and not fold_cut:
                # Lines inside document
                line1 = 0.35 <= nx <= 0.56 and 0.34 <= ny <= 0.39
                line2 = 0.35 <= nx <= 0.65 and 0.46 <= ny <= 0.51
                line3 = 0.35 <= nx <= 0.58 and 0.58 <= ny <= 0.63
                if line1 or line2 or line3:
                    r, g, b = 99, 102, 241
                else:
                    r, g, b = 248, 250, 252

            row.extend((r, g, b, alpha))
        rows.append(bytes(row))

    raw = b"".join(rows)
    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(raw, 9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", idat)
        + _png_chunk(b"IEND", b"")
    )


def create_ico(output_path: Path) -> None:
    sizes = [16, 32, 48, 64, 256]
    pngs = [_render_icon_rgba(s) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = []
    for s, png in zip(sizes, pngs):
        w = 0 if s == 256 else s
        h = 0 if s == 256 else s
        entries.append(struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(png), offset))
        offset += len(png)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(header + b"".join(entries) + b"".join(pngs))


if __name__ == "__main__":
    create_ico(Path(__file__).parent / "assets" / "app.ico")
    print("Generated assets/app.ico")
