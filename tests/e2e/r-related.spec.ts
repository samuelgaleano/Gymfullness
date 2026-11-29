import type { Page } from '@playwright/test'
import { test, expect, startAsGuest, startWorkout, state } from './fixtures'

/** Flat-press focus (src/data/focus.ts → chest_press_flat), by display name. */
const FLAT_PRESS = ['Press de banca', 'Press de pecho en máquina', 'Press en el suelo con mancuernas', 'Flexiones', 'Flexiones con rodillas apoyadas']
const FLAT_PRESS_IDS = ['bench-press', 'machine-chest-press', 'dumbbell-floor-press', 'push-up', 'knee-push-up']
const INCLINE_IDS = ['incline-bench-press', 'incline-dumbbell-press', 'decline-push-up']

const title = (page: Page) => page.locator('.wk').getByRole('heading', { level: 1 })
const toggle = (page: Page) => page.getByRole('button', { name: /^Similares/ })
const options = (page: Page) => page.locator('.wk-sim__item')

/** Start the guest workout and put «Press de banca con mancuernas» (flat DB press) as exercise 1. */
async function withExercise(page: Page, name: string) {
  await startAsGuest(page)
  await startWorkout(page)
  await page.getByRole('button', { name: 'Cambiar' }).click()
  await page.getByRole('button', { name: 'Buscar otro' }).click()
  const picker = page.getByRole('dialog', { name: 'Cambiar ejercicio' })
  await picker.getByLabel('Buscar ejercicio').fill(name)
  await picker.getByRole('button').filter({ hasText: new RegExp(`^${name}`) }).first().click()
  await expect(title(page)).toHaveText(name)
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

const firstExercise = (page: Page) =>
  state<{ id: string; sets: number; lo: number; hi: number; rest: number; done: number }>(
    page,
    `(st) => { const e = st.activeSession.exercises[0]; return { id: e.exerciseId, sets: e.sets.length, lo: e.target.repsMin, hi: e.target.repsMax, rest: e.target.restSec, done: e.sets.filter((s) => s.done).length } }`,
  )

/** Synthetic pointer swipe on the exercise header (works on touch-emulated and desktop Chromium). */
async function swipe(page: Page, dx: number, dy: number) {
  const head = page.locator('.wk-head')
  const box = (await head.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const init = { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0 }
  await head.dispatchEvent('pointerdown', { ...init, clientX: x, clientY: y })
  await head.dispatchEvent('pointerup', { ...init, clientX: x + dx, clientY: y + dy })
}

test('(r) «Similares» lists 2–3 same-focus options; picking one keeps the routine structure; Deshacer restores', async ({ page }) => {
  await withExercise(page, 'Press de banca con mancuernas')
  const before = await firstExercise(page)
  expect(before.id).toBe('dumbbell-bench-press')

  const t = toggle(page)
  await expect(t).toHaveAttribute('aria-expanded', 'false')
  const panelId = await t.getAttribute('aria-controls')
  expect(panelId).toBeTruthy()
  await t.click()
  await expect(t).toHaveAttribute('aria-expanded', 'true')
  const panel = page.locator(`[id="${panelId}"]`)
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Mismo enfoque · Press plano')).toBeVisible()

  const n = await options(page).count()
  expect(n).toBeGreaterThanOrEqual(2)
  expect(n).toBeLessThanOrEqual(3)
  const names = await page.locator('.wk-sim__name').allTextContents()
  for (const nm of names) expect(FLAT_PRESS, nm).toContain(nm)
  expect(names.some((nm) => /inclinad|declinad/i.test(nm))).toBe(false)
  // each row carries a tiny equipment hint
  await expect(page.locator('.wk-sim__hint').first()).toHaveText(/Barra|Máquina|Peso corporal|Mancuernas|Polea|Smith/)

  const pick = names[0]
  await options(page).first().click()
  await expect(title(page)).toHaveText(pick)
  await expect(t).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('.toast').filter({ hasText: pick })).toBeVisible()

  const after = await firstExercise(page)
  expect(FLAT_PRESS_IDS).toContain(after.id)
  expect({ sets: after.sets, lo: after.lo, hi: after.hi, rest: after.rest }).toEqual({
    sets: before.sets,
    lo: before.lo,
    hi: before.hi,
    rest: before.rest,
  })
  await expect(page.getByText(`Serie 1 de ${before.sets}`)).toBeVisible()
  expect(await state(page, `(st) => st.activeSession.exercises.length`)).toBe(7)

  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(title(page)).toHaveText('Press de banca con mancuernas')
  const restored = await firstExercise(page)
  expect(restored).toEqual(before)
})

test('(r) incline exercise → only incline options', async ({ page }) => {
  await withExercise(page, 'Press inclinado con mancuernas')
  await toggle(page).click()
  await expect(page.getByText('Mismo enfoque · Press inclinado')).toBeVisible()
  const n = await options(page).count()
  expect(n).toBeGreaterThanOrEqual(2)
  await options(page).first().click()
  const id = await state<string>(page, `(st) => st.activeSession.exercises[0].exerciseId`)
  expect(INCLINE_IDS).toContain(id)
})

test('(r) horizontal swipe on the header opens it; vertical drags and short swipes do not; Escape closes', async ({ page }) => {
  await withExercise(page, 'Press de banca con mancuernas')
  const t = toggle(page)
  await swipe(page, 10, 0) // too short
  await swipe(page, 50, 120) // mostly vertical (scroll)
  await expect(t).toHaveAttribute('aria-expanded', 'false')
  await swipe(page, -80, 6)
  await expect(t).toHaveAttribute('aria-expanded', 'true')
  await expect(options(page).first()).toBeVisible()

  await options(page).first().focus()
  await page.keyboard.press('Escape')
  await expect(t).toHaveAttribute('aria-expanded', 'false')
  await expect(t).toBeFocused()
  // closed panel is out of the tab order / a11y tree
  await expect(page.getByRole('button', { name: /^Cambiar a / })).toHaveCount(0)
  // nothing changed
  expect(await state<string>(page, `(st) => st.activeSession.exercises[0].exerciseId`)).toBe('dumbbell-bench-press')
})

test('(r) keyboard pick keeps focus on «Similares» (not lost to <body>)', async ({ page }) => {
  await withExercise(page, 'Press de banca con mancuernas')
  const t = toggle(page)
  await t.focus()
  await page.keyboard.press('Enter')
  await expect(t).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Tab')
  const row = page.getByRole('button', { name: /^Cambiar a / }).first()
  await expect(row).toBeFocused()
  const name = (await row.locator('.wk-sim__name').textContent())!
  await page.keyboard.press('Enter')
  await expect(title(page)).toHaveText(name)
  await expect(t).toHaveAttribute('aria-expanded', 'false')
  await expect(t).toBeFocused()
})

test.describe('small phone', () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test('(r) bottom dock: main action, assistant and mic never overlap at 360 px', async ({ page }) => {
    await withExercise(page, 'Press de banca con mancuernas')
    // one row: main action + the one mic; the assistant entry sits in the hint row above it
    const fit = () =>
      page.evaluate(() => {
        const main = document.querySelector('.wk-bottom__main') as HTMLElement
        const a = document.querySelector('.wk-voicehint__btn')!.getBoundingClientRect()
        const m = document.querySelector('.wk-mic')!.getBoundingClientRect()
        const b = main.querySelector('.btn')!.getBoundingClientRect()
        return { over: main.scrollWidth - main.clientWidth, gapMic: m.left - b.right, above: Math.min(m.top, b.top) - a.bottom, inside: a.right <= window.innerWidth && a.left >= 0 }
      })
    let r = await fit()
    expect(r.over).toBeLessThanOrEqual(0)
    expect(r.gapMic).toBeGreaterThanOrEqual(8)
    expect(r.above).toBeGreaterThanOrEqual(0)
    expect(r.inside).toBe(true)
    // rest view («Saltar descanso»)
    await page.locator('.wk-bottom__main .btn').first().click()
    await expect(page.getByRole('button', { name: /Saltar descanso/ })).toBeVisible()
    r = await fit()
    expect(r.over).toBeLessThanOrEqual(0)
    expect(r.gapMic).toBeGreaterThanOrEqual(8)
    expect(r.above).toBeGreaterThanOrEqual(0)
  })

  test('(r) works at 360 px without horizontal overflow', async ({ page }) => {
    await withExercise(page, 'Press de banca con mancuernas')
    await toggle(page).click()
    await expect(options(page).first()).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
    const box = (await page.locator('.wk-sim__box').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    const last = options(page).last()
    const name = (await last.locator('.wk-sim__name').textContent())!
    await last.click()
    await expect(title(page)).toHaveText(name)
  })
})
