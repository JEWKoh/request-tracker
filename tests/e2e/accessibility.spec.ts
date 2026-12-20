import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.js'
import { createRequest, showScreen, uniqueTitle, type Screen } from './page.js'

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

// Fails on any violation, and prints each one with its rule id, impact and target selectors.
// Passing these checks does not prove WCAG compliance.
async function expectNoViolations(page: Page, screen: Screen): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()
  const report = violations
    .map((violation) => `${violation.id} (${violation.impact}): ${violation.nodes.map((node) => node.target.join(' ')).join(' | ')}`)
    .join('\n')
  expect(violations, `Axe violations on "${screen}":\n${report}`).toEqual([])
}

async function checkScreen(page: Page, screen: Screen, name: string): Promise<void> {
  const title = uniqueTitle(name)
  await page.goto('/')
  await createRequest(page, title)
  await showScreen(page, screen, title)
  await expectNoViolations(page, screen)
}

test('T-4.44 the request list has no axe violations (F-4.12)', async ({ page }) => {
  await checkScreen(page, 'Request list', 'axe list')
})

test('T-4.45 the create form with an empty-title error has no axe violations (F-4.12)', async ({ page }) => {
  await checkScreen(page, 'Create form with an error', 'axe create error')
})

test('T-4.46 the selected request with the edit form, Undo and history has no axe violations (F-4.12)', async ({ page }) => {
  await checkScreen(page, 'Selected request', 'axe selected')
})

test('T-4.47 the edit form with an empty-title error has no axe violations (F-4.12)', async ({ page }) => {
  await checkScreen(page, 'Edit form with an error', 'axe edit error')
})
