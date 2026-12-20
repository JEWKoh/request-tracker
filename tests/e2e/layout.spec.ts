import type { Page } from '@playwright/test'
import { expect, test } from './fixtures.js'
import { createRequest, SCREENS, showScreen, uniqueTitle } from './page.js'

// The check measures horizontal overflow only. A person looks at the screenshots to judge the layout.
async function checkWidth(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 })
  const title = uniqueTitle(`layout ${width}`)
  await page.goto('/')
  await createRequest(page, title)

  for (const screen of SCREENS) {
    await showScreen(page, screen, title)
    // Saved before measuring, so a width that overflows still has its screenshot.
    if (screen === 'Selected request') await page.screenshot({ path: `layout-screenshots/layout-${width}.png`, fullPage: true })
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect.soft(scrollWidth, `${width} px, "${screen}": scrollWidth ${scrollWidth} is larger than clientWidth ${clientWidth}`).toBeLessThanOrEqual(clientWidth)
  }
}

test('T-4.50 no horizontal overflow at 320 px on each screen (F-4.16)', async ({ page }) => {
  await checkWidth(page, 320)
})

test('T-4.51 no horizontal overflow at 768 px on each screen (F-4.16)', async ({ page }) => {
  await checkWidth(page, 768)
})

test('T-4.52 no horizontal overflow at 1280 px on each screen (F-4.16)', async ({ page }) => {
  await checkWidth(page, 1280)
})
