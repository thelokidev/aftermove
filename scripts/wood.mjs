import sharp from 'sharp'

// Periodic noise produces an original seamless strip of walnut, with fine fibers
// running along the long axis. No assets or textures from the site are used.
export async function wood(path) {
  const size = 1024
  const pixels = Buffer.alloc(size * size)
  let seed = 1097
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function lattice(nx, ny) {
    const f = Float32Array.from({ length: nx * ny }, () => random() * 2 - 1)
    return (u, v) => {
      let a = (u + 2) * nx,
        b = (v + 2) * ny
      const i = Math.floor(a) % nx,
        j = Math.floor(b) % ny
      a -= Math.floor(a)
      b -= Math.floor(b)
      a = a * a * (3 - 2 * a)
      b = b * b * (3 - 2 * b)
      const r = (k) => f[k * nx + i] * (1 - a) + f[k * nx + ((i + 1) % nx)] * a
      return r(j) * (1 - b) + r((j + 1) % ny) * b
    }
  }
  const warp = lattice(7, 4),
    grain = lattice(36, 6),
    rings = lattice(89, 4),
    strips = lattice(14, 2)
  const mid = lattice(270, 9),
    fiber = lattice(790, 35),
    detail = lattice(450, 130)
  for (let i = 0; i < pixels.length; i++) {
    const x = (i % size) / size,
      y = Math.floor(i / size) / size
    const u = x + 0.016 * warp(x, y) + 0.0012 * grain(x, y)
    const vein = Math.pow((Math.sin((u * 94 + strips(u, y) * 2.5) * Math.PI * 2) + 1) / 2, 5)
    const density =
      132 +
      14 * strips(u, y) +
      14 * grain(u, y) +
      11 * rings(u, y) -
      10 * vein +
      19 * mid(u, y) +
      22 * fiber(u, y) +
      14 * detail(u, y) +
      21 * (random() - 0.5)
    pixels[i] = Math.max(0, Math.min(255, density))
  }
  await sharp(pixels, { raw: { width: size, height: size, channels: 1 } })
    .webp({ quality: 86 })
    .toFile(path)
}
