import { randomBytes } from 'node:crypto'
import { expect, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { WEB_ORIGIN } from '../support/system.js'

// Time for steps that cross a service, such as a live update or an assignment by workflow.
export const SERVICE_STEP_MS = 15_000

// "E2E <short test name> <8 random hex characters>". All tests share one event log, so each finds only its own requests.
export function uniqueTitle(name: string): string {
  return `E2E ${name} ${randomBytes(4).toString('hex')}`
}

export type Priority = 'Low' | 'Normal' | 'High'

// Both forms have a Title field, so they are found by their names.
export const createForm = (page: Page): Locator => page.getByRole('form', { name: 'New request' })
export const editForm = (page: Page): Locator => page.getByRole('form', { name: 'Edit request' })
export const historyPanel = (page: Page): Locator => page.getByRole('region', { name: 'History' })
export const statusBar = (page: Page): Locator => page.getByRole('region', { name: 'Service status' })
export const undoButton = (page: Page): Locator => page.getByRole('button', { name: 'Undo last change' })

// A request is the list button whose name contains its title.
export const requestItem = (page: Page, title: string): Locator =>
  page.getByRole('region', { name: 'Requests' }).getByRole('button', { name: title })

// The whole list row of a request: its button and the run status next to it.
export const requestRow = (page: Page, title: string): Locator =>
  page
    .getByRole('region', { name: 'Requests' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: title }) })

// Opens a new browser context on web, as a second window.
export async function openWindow(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: WEB_ORIGIN })
  const page = await context.newPage()
  await page.goto('/')
  return { context, page }
}

// The status bar shows realtime: up once the WebSocket is open, so a change made after this is heard.
export async function waitForRealtime(page: Page): Promise<void> {
  await expect(statusBar(page).getByText('realtime: up')).toBeVisible({ timeout: SERVICE_STEP_MS })
}

export async function createRequest(page: Page, title: string, priority?: Priority): Promise<void> {
  const form = createForm(page)
  await form.getByLabel('Title').fill(title)
  if (priority) await form.getByLabel('Priority').selectOption({ label: priority })
  await form.getByRole('button', { name: 'Create request' }).click()
  await expect(requestItem(page, title)).toBeVisible()
}

export async function selectRequest(page: Page, title: string): Promise<void> {
  await requestItem(page, title).click()
  await expect(editForm(page).getByLabel('Title')).toHaveValue(title)
}

export async function saveEdit(page: Page, changes: { title?: string; priority?: Priority }): Promise<void> {
  const form = editForm(page)
  if (changes.title !== undefined) await form.getByLabel('Title').fill(changes.title)
  if (changes.priority) await form.getByLabel('Priority').selectOption({ label: changes.priority })
  await form.getByRole('button', { name: 'Save' }).click()
}

// The main screens of web, which is one page. Each is a state of it.
export const SCREENS = ['Request list', 'Create form with an error', 'Selected request', 'Edit form with an error'] as const
export type Screen = (typeof SCREENS)[number]

// Loads the page again, so each screen starts from a clean page, and shows one screen for the request `title`.
// It waits until the status bar has settled, so a screen is never checked while a service shows "checking".
export async function showScreen(page: Page, screen: Screen, title: string): Promise<void> {
  await page.goto('/')
  await expect(requestItem(page, title)).toBeVisible()
  const bar = statusBar(page)
  for (const state of ['history: up', 'realtime: up', 'workflow: up']) {
    await expect(bar.getByText(state)).toBeVisible({ timeout: SERVICE_STEP_MS })
  }

  switch (screen) {
    case 'Request list':
      return
    case 'Create form with an error':
      await createForm(page).getByRole('button', { name: 'Create request' }).click()
      await expect(createForm(page).getByText('Enter a title.')).toBeVisible()
      return
    case 'Selected request':
      await selectRequest(page, title)
      await expect(historyPanel(page).getByRole('listitem').first()).toBeVisible()
      return
    case 'Edit form with an error':
      await selectRequest(page, title)
      await editForm(page).getByLabel('Title').fill('')
      await editForm(page).getByRole('button', { name: 'Save' }).click()
      await expect(editForm(page).getByText('Enter a title.')).toBeVisible()
      return
  }
}
