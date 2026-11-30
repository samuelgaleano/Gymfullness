import { test, expect, logSet, quickSession, skipRest, startAsGuest, startWorkout, state } from './fixtures'

test('a finished workout survives a hard reload right after finishing', async ({ page }) => {
  await startAsGuest(page)
  await quickSession(page) // log a set → skip rest → finish → /summary/:id
  await page.reload() // immediately: no waiting for any debounce
  await expect.poll(() => state<number>(page, `(st) => st.sessions.filter((s) => !s.deleted).length`)).toBe(1)
})

test('a logged set survives a reload shortly after logging (journal flush)', async ({ page }) => {
  await startAsGuest(page)
  await startWorkout(page)
  await logSet(page)
  await page.waitForTimeout(250) // longer than the journal delay, like a real person
  await page.reload()
  // the rest that started with that set is still running, and after skipping it we are on set 2: the set was saved
  await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible()
  await skipRest(page)
  await expect(page.getByText(/Serie 2 de/)).toBeVisible()
})
