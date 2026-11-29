import { test, expect, state, flush } from './fixtures'

/** First run: one welcome screen + one "Tu perfil" screen, ≤ 3 taps to a workout. */

test('first run as guest reaches a workout in 3 taps with the preselected profile', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/welcome$/)
  // no broken login UI when Firebase is not configured (e2e builds have no VITE_FIREBASE_*)
  await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Empezar sin cuenta' }).click() // 1
  await expect(page.getByRole('heading', { name: 'Tu perfil' })).toBeVisible()
  // sensible defaults are already selected, so "Continuar" works untouched
  await expect(page.getByRole('radio', { name: 'Ganar músculo' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('radio', { name: '3 días' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('radio', { name: 'Gimnasio' })).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('button', { name: 'Continuar' }).click() // 2
  await page.getByRole('button', { name: /Empezar entreno/ }).click() // 3
  await expect(page.getByRole('button', { name: 'Serie hecha' })).toBeVisible()

  expect(await state(page, `(st) => [st.profile.onboarded, st.plan.goal, st.plan.daysPerWeek, st.profile.equipment]`)).toEqual([
    true,
    'muscle',
    3,
    'gym',
  ])
})

test('"Saltar" goes straight to Home with the default plan, and onboarding never shows again', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Empezar sin cuenta' }).click()
  await page.getByRole('button', { name: 'Saltar por ahora' }).click()
  await expect(page.getByRole('button', { name: /Empezar entreno/ })).toBeVisible()
  expect(await state(page, `(st) => [st.profile.onboarded, st.plan.daysPerWeek, st.routines.length > 0, st.profile.name ?? null]`)).toEqual([
    true,
    3,
    true,
    null,
  ])

  await flush(page)
  await page.reload()
  await expect(page.getByRole('button', { name: /Empezar entreno/ })).toBeVisible()
  await page.goto('/welcome')
  await expect(page).not.toHaveURL(/welcome/)
  await expect(page.getByRole('button', { name: /Empezar entreno/ })).toBeVisible()
})

test('choices on "Tu perfil" shape the plan and the name greets you on Home and Perfil', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Empezar sin cuenta' }).click()
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(page.getByRole('button', { name: 'Empezar sin cuenta' })).toBeVisible()
  await page.getByRole('button', { name: 'Empezar sin cuenta' }).click()

  await page.getByLabel(/Tu nombre/).fill('Ana María')
  await page.getByRole('radio', { name: 'Ganar fuerza' }).click()
  await page.getByRole('radio', { name: '4 días' }).click()
  await page.getByRole('radio', { name: 'Sin equipo' }).click()
  await expect(page.getByRole('radio', { name: '4 días' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByText(/4 días por semana/)).toBeVisible()
  await page.getByRole('button', { name: 'Continuar' }).click()

  await expect(page.getByRole('heading', { level: 1, name: /\bAna\b/ })).toBeVisible()
  expect(await state(page, `(st) => [st.plan.goal, st.plan.daysPerWeek, st.profile.equipment, st.profile.name]`)).toEqual([
    'strength',
    4,
    'bodyweight',
    'Ana María',
  ])
  await page.getByRole('link', { name: 'Perfil' }).click()
  await expect(page.getByText('Ana María', { exact: true })).toBeVisible()
})

test('keyboard: Enter on "Empezar" lands on the "Tu perfil" heading; radios are one tab stop and move with the arrows', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Empezar sin cuenta' }).focus()
  await page.keyboard.press('Enter')
  const heading = page.getByRole('heading', { name: 'Tu perfil' })
  await expect(heading).toBeFocused()

  const goal = page.getByRole('radiogroup', { name: 'Objetivo' })
  // roving tabindex: only the checked option is in the tab order
  await expect(goal.locator('[role="radio"][tabindex="0"]')).toHaveCount(1)
  await page.getByRole('radio', { name: 'Ganar músculo' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Ganar fuerza' })).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByRole('radio', { name: 'Ganar fuerza' })).toBeFocused()
  await expect(page.getByRole('radio', { name: 'Ganar músculo' })).toHaveAttribute('aria-checked', 'false')
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('radio', { name: 'Ganar músculo' })).toHaveAttribute('aria-checked', 'true')

  // "Atrás" returns focus to the hero heading
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(page.getByRole('heading', { level: 1, name: /Entrena/ })).toBeFocused()
})
