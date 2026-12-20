import { expect, test } from './fixtures.js'
import { createRequest, requestItem, SERVICE_STEP_MS, uniqueTitle } from './page.js'

test('F-4.8 a high priority request assigns itself to on-call', async ({ page }) => {
  const title = uniqueTitle('automation')
  await page.goto('/')

  await createRequest(page, title, 'High')

  // No other action: workflow assigns the request, and the live update shows it.
  await expect(requestItem(page, title)).toContainText('on-call', { timeout: SERVICE_STEP_MS })
})
