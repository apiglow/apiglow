import { chromium } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
// No D-Bus session bus for headless Chromium: see playwright.config.js.
process.env.DBUS_SESSION_BUS_ADDRESS = '/dev/null'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } })
  await page.goto(`file://${join(root, 'brand', 'apiglow-social.svg')}`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(root, 'brand', 'apiglow-social-1280x640.png') })
} finally {
  await browser.close()
}
console.log('brand/apiglow-social-1280x640.png rendered')
