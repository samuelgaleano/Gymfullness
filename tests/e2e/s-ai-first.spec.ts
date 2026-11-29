import type { Page } from '@playwright/test'
import { test, expect, startAsGuest, state, withoutSpeech } from './fixtures'

/** AI-first flows: ask for a workout on Home → preview → start; log a set by "voice" in one go; ask anything mid-workout. */

const noAI = (page: Page) => page.route('**/api/agent', (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { enabled: false } }) : r.fulfill({ status: 404 })))

test('Home: "entrenamiento enfocado a potencia de boxeo" → preview → Empezar → first exercise', async ({ page }) => {
  await noAI(page)
  await startAsGuest(page)
  const hero = page.getByRole('region', { name: '¿Qué entrenamos hoy?' })
  await expect(hero.getByRole('heading', { name: '¿Qué entrenamos hoy?' })).toBeVisible()
  await hero.getByLabel('Qué quieres entrenar').fill('entrenamiento enfocado a potencia de boxeo')
  await hero.getByRole('button', { name: 'Armar entreno' }).click()

  const plan = page.getByRole('region', { name: 'Entreno propuesto' })
  await expect(plan).toBeVisible()
  await expect(plan.getByRole('heading', { level: 3 })).toContainText(/boxeo/i)
  const items = plan.getByRole('list', { name: 'Ejercicios' }).getByRole('listitem')
  await expect.poll(() => items.count()).toBeGreaterThanOrEqual(4)
  const first = (await items.first().locator('.home-plan__ex').innerText()).trim()
  const count = await items.count()
  await expect(items.first()).toContainText(/\d+ × /)
  // nothing started yet
  expect(await state(page, `(st) => st.activeSession`)).toBeNull()

  await plan.getByRole('button', { name: 'Empezar', exact: true }).click()
  await expect(page).toHaveURL(/\/workout$/)
  await expect(page.getByRole('heading', { name: first })).toBeVisible()
  await expect(page.getByText(`Ejercicio 1 de ${count}`)).toBeVisible()
  expect(await state<string[]>(page, `(st) => [st.activeSession.name, st.activeSession.exercises.length]`)).toEqual([expect.stringMatching(/boxeo/i), count])
})

test('Home: a suggestion chip reaches the workout in 2 taps; "Cambiar algo" refines; "Guardar" stores a routine', async ({ page }) => {
  await noAI(page)
  await startAsGuest(page)
  const routinesBefore = await state<number>(page, `(st) => st.routines.filter((r) => !r.deleted).length`)
  await page.getByRole('group', { name: 'Ideas rápidas' }).getByRole('button', { name: 'Pierna en 30 min' }).click() // 1
  const plan = page.getByRole('region', { name: 'Entreno propuesto' })
  await expect(plan).toBeVisible()
  const minutes = async () => Number((await plan.locator('.home-plan__meta').innerText()).match(/~(\d+) min/)![1])
  const before = await minutes()

  await plan.getByRole('button', { name: 'Cambiar algo' }).click()
  await page.getByLabel('Qué quieres cambiar').fill('15 minutos')
  await page.getByRole('button', { name: 'Aplicar cambio' }).click()
  await expect.poll(minutes).toBeLessThan(before)

  await plan.getByRole('button', { name: 'Guardar como rutina' }).click()
  await expect(plan.getByText('En Rutinas')).toBeVisible()
  await expect.poll(() => state<number>(page, `(st) => st.routines.filter((r) => !r.deleted).length`)).toBe(routinesBefore + 1)

  await plan.getByRole('button', { name: 'Empezar', exact: true }).click() // 2
  await expect(page.getByRole('button', { name: 'Serie hecha' }).or(page.getByRole('button', { name: /Iniciar/ })).first()).toBeVisible()
  expect(await state<boolean>(page, `(st) => !!st.activeSession && st.routines.some((r) => r.id === st.activeSession.routineId)`)).toBe(true)
})

test('workout: "hice 8 repeticiones con 70 kilos" logs 70 × 8 at once and the rest is running', async ({ page }) => {
  await noAI(page)
  await withoutSpeech(page)
  await startAsGuest(page)
  await page.getByRole('button', { name: /Empezar entreno/ }).click()
  await expect(page.getByRole('button', { name: 'Serie hecha' })).toBeVisible()
  // exactly one mic (the text box stands in for it without speech) and one assistant entry
  await expect(page.getByRole('button', { name: /dictar|Escribir serie/ })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Abrir asistente' })).toHaveCount(1)

  let posts = 0
  page.on('request', (r) => {
    if (r.url().includes('/api/agent') && r.method() === 'POST') posts++
  })
  await page.getByRole('button', { name: 'Escribir serie' }).click()
  await page.getByLabel('Serie o comando').fill('hice 8 repeticiones con 70 kilos')
  await page.getByRole('button', { name: 'Enviar' }).click()
  await expect(page.getByText('70 kg × 8').first()).toBeVisible()
  await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible()
  await expect
    .poll(() => state(page, `(st) => { const s = st.activeSession.exercises[0].sets[0]; return [s.done, s.weight, s.reps, !!st.activeSession.rest] }`))
    .toEqual([true, 70, 8, true])
  expect(posts).toBe(0)
})

test('workout: anything that is not a set is answered by the assistant right in the dock', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/agent', async (r) => {
    if (r.request().method() === 'GET') return r.fulfill({ json: { enabled: true } })
    const body = r.request().postDataJSON() as { messages: { role: string; text?: string }[] }
    asked.push(body.messages.filter((m) => m.role === 'user').at(-1)?.text ?? '')
    return r.fulfill({ json: { message: { text: 'Vas muy bien: mantén el ritmo y cuida la técnica.', tool_calls: [] } } })
  })
  await withoutSpeech(page)
  await startAsGuest(page)
  await page.getByRole('button', { name: /Empezar entreno/ }).click()
  await expect(page.getByRole('button', { name: 'Serie hecha' })).toBeVisible()

  await page.getByRole('button', { name: 'Escribir serie' }).click()
  await page.getByLabel('Serie o comando').fill('cuéntame algo que me motive')
  await page.getByRole('button', { name: 'Enviar' }).click()
  const reply = page.getByRole('status', { name: 'Respuesta del asistente' })
  await expect(reply).toContainText('Vas muy bien', { timeout: 10_000 })
  expect(asked.at(-1)).toContain('cuéntame algo que me motive')
  // nothing was logged, no "No te entendí"
  expect(await state<number>(page, `(st) => st.activeSession.exercises.flatMap((e) => e.sets).filter((s) => s.done).length`)).toBe(0)
  await expect(page.getByText(/No te entend|No te cog|se me fue|No te escuch|se me enred|no lo entend/)).toHaveCount(0)

  // the conversation continues in the assistant
  await reply.getByRole('button', { name: 'Ver conversación' }).click()
  const dlg = page.getByRole('dialog', { name: 'Asistente de entrenamiento' })
  await expect(dlg.getByRole('log', { name: 'Conversación' })).toContainText('cuéntame algo que me motive')
  await expect(dlg.getByRole('log', { name: 'Conversación' })).toContainText('Vas muy bien')
})

test('workout: a technique question is answered locally (offline-safe) without leaving the screen', async ({ page }) => {
  await noAI(page)
  await withoutSpeech(page)
  await startAsGuest(page)
  await page.getByRole('button', { name: /Empezar entreno/ }).click()
  await page.getByRole('button', { name: 'Escribir serie' }).click()
  await page.getByLabel('Serie o comando').fill('¿cómo respiro?')
  await page.getByRole('button', { name: 'Enviar' }).click()
  const reply = page.getByRole('status', { name: 'Respuesta del asistente' })
  await expect(reply).toContainText(/aire|respira/i)
  await reply.getByRole('button', { name: 'Cerrar respuesta' }).click()
  await expect(reply).toHaveCount(0)
  await expect(page).toHaveURL(/\/workout$/)
})

test('Home composer a11y: the plan is announced, and dismissing it returns focus to the input', async ({ page }) => {
  await noAI(page)
  await startAsGuest(page)
  const hero = page.getByRole('region', { name: '¿Qué entrenamos hoy?' })
  const input = hero.getByLabel('Qué quieres entrenar')
  await input.fill('entrenamiento enfocado a potencia de boxeo')
  await input.press('Enter')
  const plan = page.getByRole('region', { name: 'Entreno propuesto' })
  await expect(plan).toBeVisible()
  await expect(hero.getByRole('status').filter({ hasText: /Listo: .*boxeo.*Empezar/i })).toHaveCount(1)
  await plan.getByRole('button', { name: 'Descartar propuesta' }).click()
  await expect(plan).toHaveCount(0)
  await expect(input).toBeFocused()
})

test('"Cambiar algo": "sin mancuernas" is a constraint (no dumbbells), not a request for them', async ({ page }) => {
  await noAI(page)
  await startAsGuest(page)
  const hero = page.getByRole('region', { name: '¿Qué entrenamos hoy?' })
  await hero.getByLabel('Qué quieres entrenar').fill('rutina de pierna')
  await hero.getByRole('button', { name: 'Armar entreno' }).click()
  const plan = page.getByRole('region', { name: 'Entreno propuesto' })
  await expect(plan).toBeVisible()
  await plan.getByRole('button', { name: 'Cambiar algo' }).click()
  await hero.getByLabel('Qué quieres cambiar').fill('sin mancuernas')
  await hero.getByRole('button', { name: 'Aplicar cambio' }).click()
  // the refined plan is back (the input asks for a new request again) and proposes nothing with dumbbells
  // (before the fix "sin mancuernas" switched the plan to goblet squats and dumbbell RDLs)
  await expect(hero.getByLabel('Qué quieres entrenar')).toBeVisible()
  const list = plan.getByRole('list', { name: 'Ejercicios' })
  await expect(list).toBeVisible()
  await expect(list).not.toContainText(/mancuerna|goblet/i)
})
