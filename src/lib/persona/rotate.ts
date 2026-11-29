import type { Rng } from './types'

/** Small deterministic PRNG (mulberry32) so tests can replay a conversation. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Picks indexes at random but never the same one twice in a row for the same key.
 * `rng` is injectable (seededRng in tests); the default is Math.random.
 */
export function createRotator(rng: Rng = Math.random) {
  const last = new Map<string, number>()
  return {
    pick(key: string, n: number): number {
      if (n <= 1) return 0
      const prev = last.get(key)
      const span = prev === undefined || prev >= n ? n : n - 1
      let i = Math.min(span - 1, Math.max(0, Math.floor(rng() * span)))
      if (prev !== undefined && prev < n && i >= prev) i += 1
      last.set(key, i)
      return i
    },
    reset(): void {
      last.clear()
    },
  }
}

export type Rotator = ReturnType<typeof createRotator>
