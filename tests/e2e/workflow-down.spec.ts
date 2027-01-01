import { expect, test } from './fixtures.js'
import type { System } from '../support/system.js'
import { waitFor } from '../support/waitFor.js'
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

// Each failed delivery attempt of the history outbox logs one line like "Delivering event seq 7 to workflow failed: status 503."
const failedDeliveries = (system: System): number => system.historyOutput().split('Delivering event seq').filter((part) => part.includes('to workflow failed')).length

test('F-4.9, F-4.10 and F-4.11 the app works with workflow stopped and catches up when it starts again', async ({ page, system }) => {
  test.setTimeout(90_000)
  try {
    // A request that exists before workflow stops, so the list has a row to show, also when this test runs alone.
    const existing = uniqueTitle('workflow down existing')
    await page.goto('/')
    await createRequest(page, existing)
    const high = uniqueTitle('workflow down high')

    await system.stopWorkflow()
    await page.goto('/')

    await test.step('F-4.9 the notice shows once and the list loads', async () => {
      await expect(page.getByText(UNAVAILABLE)).toHaveCount(1, { timeout: SERVICE_STEP_MS })
      await expect(requestItem(page, existing)).toBeVisible()
      await expect(page.getByRole('region', { name: 'Requests' }).getByRole('alert')).toHaveCount(0)
    })

    await test.step('F-4.10 create, edit and undo work, and a high priority request stays unassigned', async () => {
      const normal = uniqueTitle('workflow down normal')
      await createRequest(page, normal)
      await selectRequest(page, normal)
      await saveEdit(page, { priority: 'Low' })
      await expect(requestItem(page, normal)).toContainText('Low')
      await expect(historyPanel(page).getByRole('listitem').filter({ hasText: /updated/ }).filter({ hasText: 'priority: Low' })).toHaveCount(1)
      await undoButton(page).click()
      await expect(requestItem(page, normal)).toContainText('Normal')

      await createRequest(page, high, 'High')
      // T-6.57: history delivers in order, so it keeps retrying the first waiting event. Two failed attempts after the
      // create mean that one began after the request existed, so an assignment could have shown by now.
      const failedBefore = failedDeliveries(system)
      await waitFor(() => failedDeliveries(system) >= failedBefore + 2, {
        timeoutMs: 20_000,
        description: 'history to try to deliver to workflow again after the create',
      })
      await expect(requestItem(page, high)).toContainText('Unassigned')
      await expect(page.getByText(UNAVAILABLE)).toHaveCount(1)
    })

    await test.step('F-4.11 workflow starts again, the request is assigned and the run status returns', async () => {
      await system.startWorkflow()
      await expect(requestItem(page, high)).toContainText('on-call', { timeout: 20_000 })
      await expect(requestRow(page, high).getByText('Automation: succeeded')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByText(UNAVAILABLE)).toHaveCount(0)
    })
  } finally {
    // Leaves workflow running for the next test, also when this one failed while it was stopped.
    await system.startWorkflow()
  }
})
