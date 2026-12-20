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
