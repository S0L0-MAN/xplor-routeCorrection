import { expect, test } from '@playwright/test'
import { loadRoutes, openApp } from './helpers'

test('mobile: welcome and panel fit the screen', async ({ page }) => {
  await openApp(page)
  await expect(page.getByTestId('db-picker')).toBeInViewport()
  await loadRoutes(page)
  const panel = page.getByRole('complementary', { name: 'Fix stops' })
  const vp = page.viewportSize()!
  // wait for the slide-in animation to settle
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThanOrEqual(0)
  const box = (await panel.boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width)
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height)
  await expect(page.getByTestId('start-fix')).toBeInViewport()
})
