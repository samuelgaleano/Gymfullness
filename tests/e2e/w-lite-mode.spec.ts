import { test, expect, startAsGuest } from './fixtures'

test('Modo ligero: toggle in Perfil turns off motion + blur everywhere and survives a reload', async ({ page }) => {
  await page.route('**/api/agent', (r) => r.fulfill({ json: { enabled: false } }))
  await startAsGuest(page)
  await page.getByRole('link', { name: 'Perfil' }).click()
  const toggle = page.getByRole('switch', { name: 'Modo ligero' })
  await toggle.scrollIntoViewIfNeeded()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await toggle.click()
  await expect(page.locator('html')).toHaveAttribute('data-lite', '1')
  // no element may still animate, transition or blur
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => {
        const c = getComputedStyle(el)
        const dur = (v: string) => v.split(',').some((x) => parseFloat(x) * (x.includes('ms') ? 1 : 1000) > 1)
        return dur(c.transitionDuration) || dur(c.animationDuration) || (c.backdropFilter && c.backdropFilter !== 'none')
      })
      .map((el) => el.className.toString())
      .slice(0, 5),
  )
  expect(offenders, 'elements still animating/blurring in lite mode').toEqual([])
  await page.waitForTimeout(300)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-lite', '1')
  await page.getByRole('link', { name: 'Perfil' }).click()
  await page.getByRole('switch', { name: 'Modo ligero' }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('switch', { name: 'Modo ligero' })).toHaveAttribute('aria-checked', 'true')
  // and it can be turned off again
  await page.getByRole('switch', { name: 'Modo ligero' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-lite', '1')
})
