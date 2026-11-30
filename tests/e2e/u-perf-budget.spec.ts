import { test, expect, startAsGuest, startWorkout, skipRest } from './fixtures'

/**
 * Runtime budgets on a throttled phone profile (4x CPU slowdown), measured from inside the page:
 * long tasks, React commits (via the DevTools hook, which production React calls) and IndexedDB writes.
 * Budgets leave ~2x headroom over the measured values so a loaded CI box does not flake.
 */
test.describe('runtime budgets (4x CPU)', () => {
  test('a scripted workout stays smooth, writes little and loses nothing', async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== 'android', 'CPU-throttled lab run: once is enough')
    test.setTimeout(90_000)

    await page.addInitScript(() => {
      const w = window as any
      const M = (w.__b = { phase: 'boot', long: [] as { ph: string; dur: number }[], commits: {} as Record<string, number>, bigPuts: {} as Record<string, number>, journalPuts: {} as Record<string, number>, bytes: {} as Record<string, number> })
      w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        renderers: new Map(),
        inject: () => 1,
        checkDCE() {},
        onScheduleFiberRoot() {},
        onCommitFiberUnmount() {},
        onPostCommitFiberRoot() {},
        onCommitFiberRoot() {
          M.commits[M.phase] = (M.commits[M.phase] ?? 0) + 1
        },
      }
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (v: unknown, k?: IDBValidKey) {
        const key = String(k)
        const len = typeof v === 'string' ? v.length : 0
        if (key === 'gymfullness:v1') M.bigPuts[M.phase] = (M.bigPuts[M.phase] ?? 0) + 1
        else if (key === 'gymfullness:v1:active') M.journalPuts[M.phase] = (M.journalPuts[M.phase] ?? 0) + 1
        M.bytes[M.phase] = (M.bytes[M.phase] ?? 0) + len
        return put.call(this, v as never, k)
      }
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) M.long.push({ ph: M.phase, dur: e.duration })
      }).observe({ type: 'longtask' })
    })
    const phase = (name: string) => page.evaluate((n) => ((window as any).__b.phase = n), name)

    await startAsGuest(page)
    await page.waitForTimeout(500)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })

    await phase('start')
    await startWorkout(page)
    await phase('log')
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(500)
      await page.getByRole('button', { name: 'Serie hecha' }).click()
      await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible()
      await skipRest(page)
    }

    // the active workout is journaled quickly (a few KB), long before the big record is due
    await page.waitForTimeout(400)
    const journal = await page.evaluate(
      async () =>
        new Promise<string | undefined>((res) => {
          const open = indexedDB.open('keyval-store')
          open.onsuccess = () => {
            const g = open.result.transaction('keyval').objectStore('keyval').get('gymfullness:v1:active')
            g.onsuccess = () => res(g.result)
          }
        }),
    )
    expect(journal, 'journal record').toBeTruthy()
    const done = (JSON.parse(journal!).value.exercises as { sets: { done: boolean }[] }[]).flatMap((e) => e.sets).filter((s) => s.done).length
    expect(done).toBe(3)

    // one rest, left to run
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Serie hecha' }).click()
    await expect(page.getByRole('region', { name: 'Descanso' })).toBeVisible()
    await page.waitForTimeout(600)
    await phase('rest')
    await page.waitForTimeout(6000)
    await phase('after')

    const m = await page.evaluate(() => (window as any).__b)
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
    const maxLong = Math.max(0, ...m.long.filter((l: { ph: string }) => l.ph !== 'boot' && l.ph !== 'start').map((l: { dur: number }) => l.dur))
    console.log(
      `long max ${Math.round(maxLong)} ms | commits/s on rest ${((m.commits.rest ?? 0) / 6).toFixed(1)} | big writes ${sum(m.bigPuts)} journal writes ${sum(m.journalPuts)} | bytes in rest ${m.bytes.rest ?? 0}`,
    )

    // no long task above 250 ms while logging sets or resting
    expect(maxLong).toBeLessThan(250)
    // the countdown re-renders about once a second (it used to be 4x/s plus the clock)
    expect((m.commits.rest ?? 0) / 6).toBeLessThan(3.5)
    // while resting nothing but the (tiny) journal may be written
    expect((m.bigPuts.rest ?? 0) + (m.bigPuts.after ?? 0)).toBeLessThanOrEqual(1)
    expect(m.bytes.rest ?? 0).toBeLessThan(64 * 1024)
    // three logged sets must not rewrite the whole state three times over
    expect(m.bigPuts.log ?? 0).toBeLessThanOrEqual(1)
  })
})
