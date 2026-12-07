/* Header-only size probes: cheap admission control before any decode.
   Returns null when the format is not recognised here (AVIF etc.) — the
   worker still enforces the megapixel limit after decoding. Pure. */

export function probeSize(u: Uint8Array, _sourceBytes = 0): { w: number; h: number } | null {
  if (u.length < 4) return null;
  // PNG
  if (u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47 && u.length >= 24)
    return { w: (u[16] << 24) | (u[17] << 16) | (u[18] << 8) | u[19], h: (u[20] << 24) | (u[21] << 16) | (u[22] << 8) | u[23] };
  // GIF
  if (u[0] === 0x47 && u[1] === 0x49 && u[2] === 0x46 && u.length >= 10) return { w: u[6] | (u[7] << 8), h: u[8] | (u[9] << 8) };
  // BMP
  if (u[0] === 0x42 && u[1] === 0x4d && u.length >= 26)
    return { w: Math.abs((u[18] | (u[19] << 8) | (u[20] << 16) | (u[21] << 24)) >>> 0), h: Math.abs((u[22] | (u[23] << 8) | (u[24] << 16) | (u[25] << 24)) >>> 0) };
  // ICO (first entry)
  if (u[0] === 0 && u[1] === 0 && u[2] === 1 && u[3] === 0 && u.length >= 8)
    return { w: u[6] || 256, h: u[7] || 256 };
  // JPEG: walk to a SOFn
  if (u[0] === 0xff && u[1] === 0xd8) {
    let o = 2;
    while (o + 9 < u.length) {
      if (u[o] !== 0xff) break;
      const m = u[o + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return { h: (u[o + 5] << 8) | u[o + 6], w: (u[o + 7] << 8) | u[o + 8] };
      const len = (u[o + 2] << 8) | u[o + 3];
      o += 2 + len;
    }
    return null;
  }
  // WebP
  if (u.length > 30 && u[0] === 0x52 && u[1] === 0x49 && u[2] === 0x46 && u[3] === 0x46 && u[8] === 0x57 && u[9] === 0x45 && u[10] === 0x42 && u[11] === 0x50) {
    const fourcc = String.fromCharCode(u[12], u[13], u[14], u[15]);
    if (fourcc === 'VP8X') return { w: 1 + ((u[24] | (u[25] << 8) | (u[26] << 16)) >>> 0), h: 1 + ((u[27] | (u[28] << 8) | (u[29] << 16)) >>> 0) };
    if (fourcc === 'VP8 ') return { w: ((u[26] | (u[27] << 8)) & 0x3fff) >>> 0, h: ((u[28] | (u[29] << 8)) & 0x3fff) >>> 0 };
    if (fourcc === 'VP8L') {
      const bits = u[21] | (u[22] << 8) | (u[23] << 16) | (u[24] << 24);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}
