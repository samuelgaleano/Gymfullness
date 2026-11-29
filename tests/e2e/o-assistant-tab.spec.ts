import { test, expect, startAsGuest } from './fixtures'

test('assistant is a tab-bar entry on every tab; nothing floats over page content', async ({ page }) => {
  // the static preview server has no serverless functions: answer the availability probe like a deploy without AI key
  await page.route('**/api/agent', (r) => r.fulfill({ json: { enabled: false } }))
  await page.route('**/api/coach', (r) => r.fulfill({ json: { enabled: false } }))
  await startAsGuest(page)
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  await expect(nav.getByRole('link')).toHaveCount(4)
  for (const tab of ['Rutinas', 'Progreso', 'Perfil']) {
    await nav.getByRole('link', { name: tab }).click()
    // no fixed-position element other than the tab bar / toasts / pill may sit above the page body
    const floating = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('body *')]
        .filter((el) => getComputedStyle(el).position === 'fixed' && el.getBoundingClientRect().width > 0)
        .map((el) => el.className.toString())
        .filter((c) => !/tabbar|toaster|aurora|wk-pill|sheet/.test(c)),
    )
    expect(floating, `floating elements on ${tab}`).toEqual([])
    await nav.getByRole('button', { name: 'Abrir asistente' }).click()
    await expect(page.getByRole('dialog', { name: 'Asistente de entrenamiento' })).toBeVisible()
    await page.getByRole('button', { name: 'Cerrar asistente' }).click()
    await expect(page.getByRole('dialog', { name: 'Asistente de entrenamiento' })).toHaveCount(0)
  }
})

test('active-workout pill: hidden on Home (the hero shows it), visible elsewhere and never hides content', async ({ page }) => {
  await page.route('**/api/agent', (r) => r.fulfill({ json: { enabled: false } }))
  await startAsGuest(page)
  await page.getByRole('button', { name: /Empezar entreno/ }).click()
  await expect(page.getByRole('button', { name: 'Serie hecha' })).toBeVisible()
  await page.getByRole('button', { name: 'Minimizar entreno' }).or(page.getByRole('link', { name: /Inicio|Volver/ })).first().click().catch(() => page.goto('/'))
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Continuar entreno/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Volver al entreno/ })).toHaveCount(0)
  await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('link', { name: 'Progreso' }).click()
  await expect(page.getByRole('link', { name: /Volver al entreno/ })).toBeVisible()
  const space = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--pill-space').trim())
  expect(space).toBe('76px')
})
