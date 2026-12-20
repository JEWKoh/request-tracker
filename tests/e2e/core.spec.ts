import { expect, test } from './fixtures.js'
import { createRequest, historyPanel, requestItem, saveEdit, selectRequest, undoButton, uniqueTitle } from './page.js'

test('F-4.6 create, raise the priority, see the history and undo', async ({ page }) => {
  const title = uniqueTitle('core')
  await page.goto('/')

  await createRequest(page, title)
  const item = requestItem(page, title)
  await expect(item).toContainText('Normal')

  await selectRequest(page, title)
  await saveEdit(page, { priority: 'High' })
  await expect(item).toContainText('High')

  const entries = historyPanel(page).getByRole('listitem')
  await expect(entries.filter({ hasText: /Alice\s+created/ })).toHaveCount(1)
  await expect(entries.filter({ hasText: /Alice\s+updated/ }).filter({ hasText: 'priority: High' })).toHaveCount(1)

  await undoButton(page).click()
  await expect(item).toContainText('Normal')
  await expect(item).not.toContainText('High')
  await expect(entries.filter({ hasText: /Alice\s+undid a change/ })).toHaveCount(1)
})
