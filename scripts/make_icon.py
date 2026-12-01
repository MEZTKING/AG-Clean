"""Generate a crisp multi-resolution Windows .ico icon for AG Clean (pure Python)."""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def _make_png(size: int) -> bytes:
    """Render a sleek rounded-square indigo/purple/cyan storage-radar icon as RGBA PNG."""
    raw = bytearray()
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    radius = size * 0.48
    corner_r = size * 0.22
    half = size * 0.48

    for y in range(size):
        raw.append(0)  # PNG filter type 0
        for x in range(size):
            dx = abs(x - cx)
            dy = abs(y - cy)

            # Signed distance to rounded square
            qx = max(dx - (half - corner_r), 0.0)
            qy = max(dy - (half - corner_r), 0.0)
            dist_box = math.hypot(qx, qy) - corner_r

            if dist_box > 1.0:
                raw.extend((0, 0, 0, 0))
                continue

            alpha = max(0.0, min(1.0, 1.0 - dist_box))

            # Background diagonal gradient: indigo (#4f46e5) -> purple (#7c3aed) -> cyan (#06b6d4)
            t = (x + y) / max(1.0, 2.0 * (size - 1))
            if t < 0.55:
                u = t / 0.55
                r = int(79 + (124 - 79) * u)
                g = int(70 + (58 - 70) * u)
                b = int(229 + (237 - 229) * u)
            else:
                u = (t - 0.55) / 0.45
                r = int(124 + (6 - 124) * u)
                g = int(58 + (182 - 58) * u)
                b = int(237 + (212 - 237) * u)

            # Concentric white radar rings + pie sweep highlight
            d_center = math.hypot(x - cx, y - cy) / radius
            angle = math.atan2(y - cy, x - cx)

            ring1 = abs(d_center - 0.62) < (0.095 if size <= 32 else 0.075)
            ring2 = abs(d_center - 0.34) < (0.095 if size <= 32 else 0.07)
            center_dot = d_center < 0.14
            sweep_line = (
                0.0 <= d_center <= 0.64
                and abs(angle - (-math.pi / 4.0)) < (0.14 if size <= 32 else 0.08)
            )

            if center_dot or ring1 or ring2 or sweep_line:
                blend = 0.94 if (center_dot or sweep_line) else 0.78
                r = int(r * (1 - blend) + 255 * blend)
                g = int(g * (1 - blend) + 255 * blend)
                b = int(b * (1 - blend) + 255 * blend)

            raw.extend((r, g, b, int(alpha * 255)))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", idat)
        + chunk(b"IEND", b"")
    )


def build_ico(output_path: Path) -> None:
    sizes = [16, 32, 48, 64, 128, 256]
    pngs = [_make_png(s) for s in sizes]

    header = struct.pack("<HHH", 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = bytearray()
    for s, data in zip(sizes, pngs):
        w = 0 if s >= 256 else s
        h = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(data), offset))
        offset += len(data)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(header + bytes(entries) + b"".join(pngs))


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    out = root / "assets" / "ag_clean.ico"
    build_ico(out)
    print(f"Generated icon: {out} ({out.stat().st_size:,} bytes)")
