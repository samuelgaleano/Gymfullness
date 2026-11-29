/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Containers that hold frosted-glass children must not keep their entrance animation applied after it
 * ends (`animation-fill-mode: both|forwards`). A filled transform keeps the container a composited layer
 * and Chromium then stops blurring every backdrop-filter inside it: the "hielo" glass turns into a
 * see-through tint (seen on the routine editor's Empezar/Guardar bar). It also overrode the sheet's
 * drag-to-dismiss inline transform.
 */
const CASES: [file: string, keyframes: string][] = [
  ['src/styles/base.css', 'screen-in'],
  ['src/ui/ui.css', 'sheet-up'],
  ['src/screens/assistant/assistant.css', 'as-up'],
  ['src/screens/progress/progress.css', 'pg-in'],
  ['src/screens/routines/wizard.css', 'rt-wiz-in'],
]

describe('entrance animations of glass containers', () => {
  for (const [file, name] of CASES) {
    it(`${name} (${file}) does not fill forwards`, () => {
      const css = readFileSync(resolve(process.cwd(), file), 'utf8')
      const uses = [...css.matchAll(new RegExp(`animation:\\s*${name}\\b([^;]*);`, 'g'))].map((m) => m[1])
      expect(uses.length, `${name} is used in ${file}`).toBeGreaterThan(0)
      for (const u of uses) expect(u, `${name}: ${u}`).not.toMatch(/\b(both|forwards)\b/)
    })
  }
})
