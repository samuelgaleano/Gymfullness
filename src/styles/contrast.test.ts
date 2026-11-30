/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/** Contrast check computed from the design-token values (dark + light), WCAG 2.x. */

type RGBA = [number, number, number, number]

function parseColor(v: string): RGBA {
  const s = v.trim()
  if (s.startsWith('#')) {
    const h = s.slice(1)
    const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), 1]
  }
  const m = s.match(/rgba?\(([^)]+)\)/)
  if (!m) throw new Error(`unparsable color ${v}`)
  const [r, g, b, a = '1'] = m[1].split(',').map((x) => x.trim())
  return [Number(r), Number(g), Number(b), Number(a)]
}

function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3]
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1]
}

function lum([r, g, b]: RGBA): number {
  const f = (c: number) => {
    const x = c / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

export function contrast(fg: RGBA, bg: RGBA): number {
  const f = over(fg, bg)
  const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
}

function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].replace(/\/\*.*?\*\//g, '').trim()
  return out
}

const css = readFileSync(resolve(process.cwd(), 'src/styles/tokens.css'), 'utf8')
const blockAfter = (marker: string): string => {
  const start = css.indexOf(marker)
  if (start < 0) throw new Error(`missing ${marker}`)
  return css.slice(start, css.indexOf('\n}', start))
}
// Light is the :root default; dark is [data-theme='dark'] (and the same values under auto + OS dark).
const light = tokens(blockAfter(':root {'))
const dark = { ...light, ...tokens(blockAfter(":root[data-theme='dark'] {")) }
const autoDark = { ...light, ...tokens(blockAfter(":root[data-theme='auto'] {")) }

const themes = { light, dark }

describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
  const bg = parseColor(t.bg)
  // text sits on the page or on a glass card (translucent white over the page background)
  const surfaces: [string, RGBA][] = [
    ['page', bg],
    ['glass', over(parseColor(t.glass), bg)],
    ['glass-strong', over(parseColor(t['glass-strong']), bg)],
    ['glass-hover', over(parseColor(t['glass-hover']), bg)], // pressed / hover fill
    ['accent-soft chip on page', over(parseColor(t['accent-soft']), bg)],
    ['accent-soft chip on glass', over(parseColor(t['accent-soft']), over(parseColor(t.glass), bg))],
  ]
  const texts: [string, number][] = [
    ['text', 7],
    ['text-2', 4.5],
    ['accent-text', 4.5],
    ['danger', 4.5],
    ['rest', 4.5], // timer numerals, "Descanso" label and rest chips
    ['pr', 3],
    ['warning', 3], // "Errores comunes" bullets, confirm-card border
    ['success', 3],
  ]
  for (const [token, min] of texts) {
    it(`--${token} ≥ ${min}:1 on every surface`, () => {
      for (const [sname, s] of surfaces) {
        const c = contrast(parseColor(t[token]), s)
        expect(c, `${token} on ${sname}: ${c.toFixed(2)}`).toBeGreaterThanOrEqual(min)
      }
    })
  }

  it('--accent-ui (switch track, rings, bars, progress fills) is >= 3:1 on page and cards (WCAG 1.4.11)', () => {
    for (const [sname, s] of surfaces.slice(0, 3)) {
      const c = contrast(parseColor(t['accent-ui']), s)
      expect(c, `accent-ui on ${sname}: ${c.toFixed(2)}`).toBeGreaterThanOrEqual(3)
    }
  })

  it('--text-on-accent is readable on the accent button', () => {
    const accent = parseColor(t.accent)
    expect(contrast(parseColor(t['text-on-accent'] ?? '#0b0d08'), accent)).toBeGreaterThanOrEqual(7)
  })

  it('--text-3 (hint text) is ≥ 4.5:1 on the page and on glass ("hielo" system)', () => {
    for (const [sname, s] of surfaces) {
      const c = contrast(parseColor(t['text-3']), s)
      expect(c, `text-3 on ${sname}: ${c.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('--text-on-rest is readable on the rest button', () => {
    expect(contrast(parseColor(t['text-on-rest']), parseColor(t.rest))).toBeGreaterThanOrEqual(4.5)
  })

  it('--text-3 (hint text) is documented as ≥ 3:1 on the page', () => {
    // Used for captions/axis labels only. WCAG body text wants 4.5; track the real number here.
    expect(contrast(parseColor(t['text-3']), bg)).toBeGreaterThanOrEqual(3)
  })
})

describe('auto theme', () => {
  it('uses exactly the dark palette when the OS prefers dark', () => {
    expect(autoDark).toEqual(dark)
  })
})
