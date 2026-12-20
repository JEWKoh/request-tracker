import { expect, test } from './fixtures.js'
import { createRequest, openWindow, requestItem, SERVICE_STEP_MS, saveEdit, selectRequest, undoButton, uniqueTitle, waitForRealtime } from './page.js'

test('F-4.7 a change in one window appears in the other without a reload', async ({ browser }) => {
  const a = await openWindow(browser)
  const b = await openWindow(browser)
  try {
    // A marker on window B's page. A reload would remove it.
    await b.page.evaluate(() => Object.assign(window, { noReload: true }))
    await waitForRealtime(a.page)
    await waitForRealtime(b.page)
    const title = uniqueTitle('live')
    // A different title with its own random part, so one title is never part of the other.
    const renamed = uniqueTitle('live renamed')

    await createRequest(a.page, title)
    await expect(requestItem(b.page, title)).toBeVisible({ timeout: SERVICE_STEP_MS })

    await selectRequest(a.page, title)
    await saveEdit(a.page, { title: renamed })
    await expect(requestItem(b.page, renamed)).toBeVisible({ timeout: SERVICE_STEP_MS })
    await expect(requestItem(b.page, title)).toHaveCount(0)

    await undoButton(a.page).click()
    await expect(requestItem(b.page, title)).toBeVisible({ timeout: SERVICE_STEP_MS })
    await expect(requestItem(b.page, renamed)).toHaveCount(0)

    expect(await b.page.evaluate(() => 'noReload' in window)).toBe(true)
  } finally {
    await a.context.close()
    await b.context.close()
  }
})
