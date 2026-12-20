import { expect, test } from './fixtures.js'
import {
  createRequest,
  historyPanel,
  requestItem,
  requestRow,
  saveEdit,
  selectRequest,
  SERVICE_STEP_MS,
  undoButton,
  uniqueTitle,
} from './page.js'

const UNAVAILABLE = 'Run status unavailable'

test('F-4.9, F-4.10 and F-4.11 the app works with workflow stopped and catches up when it starts again', async ({ page, system }) => {
  test.setTimeout(90_000)
  try {
    // A request that exists before workflow stops, so the list has a row to show, also when this test runs alone.
    const existing = uniqueTitle('workflow down existing')
    await page.goto('/')
    await createRequest(page, existing)

    await system.stopWorkflow()
    await page.goto('/')

    // F-4.9: the notice shows once, and the list loads: the request is shown and the list has no error.
    await expect(page.getByText(UNAVAILABLE)).toHaveCount(1, { timeout: SERVICE_STEP_MS })
    await expect(requestItem(page, existing)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Requests' }).getByRole('alert')).toHaveCount(0)

    // F-4.10: create, edit and undo work, and a high priority request stays unassigned.
    const normal = uniqueTitle('workflow down normal')
    await createRequest(page, normal)
    await selectRequest(page, normal)
    await saveEdit(page, { priority: 'Low' })
    await expect(requestItem(page, normal)).toContainText('Low')
    await expect(historyPanel(page).getByRole('listitem').filter({ hasText: /updated/ }).filter({ hasText: 'priority: Low' })).toHaveCount(1)
    await undoButton(page).click()
    await expect(requestItem(page, normal)).toContainText('Normal')

    const high = uniqueTitle('workflow down high')
    await createRequest(page, high, 'High')
    await expect(requestItem(page, high)).toContainText('Unassigned')
    await expect(page.getByText(UNAVAILABLE)).toHaveCount(1)

    // F-4.11: workflow starts again, the waiting request is assigned, and the run status returns, with no reload.
    await system.startWorkflow()
    await expect(requestItem(page, high)).toContainText('on-call', { timeout: 20_000 })
    await expect(requestRow(page, high).getByText('Automation: succeeded')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(UNAVAILABLE)).toHaveCount(0)
  } finally {
    // Leaves workflow running for the next test, also when this one failed while it was stopped.
    await system.startWorkflow()
  }
})
