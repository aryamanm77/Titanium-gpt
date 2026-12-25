import { chromium } from '../frontend/node_modules/@playwright/test/index.mjs'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const server = process.env.TITANIUM_URL || 'http://127.0.0.1:8080'
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } })
  const errors = [],
    requests = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => requests.push(r.url()))
  page.setDefaultTimeout(20000)
  await page.goto(server)
  await page.locator('.drop').waitFor()
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const choose = async (name) => {
    await btn('Output format').click()
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
  }
  await page.evaluate(() => document.fonts.ready)
  if (process.env.SCREENSHOT_DIR)
    await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/desktop.png', animations: 'disabled' })
  const before = requests.length
  await btn('Units').click()
  await page.getByLabel('Units input').fill('1')
  await btn('Convert').click()
  await page.locator('pre').waitFor()
  assert.match(await page.locator('pre').innerText(), /3.2808/)
  assert.ok(!requests.slice(before).some((url) => url.includes('/api/jobs')))
  await btn('Files').click()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'data.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\nLondon,2') })
  await page.locator('.file-list').waitFor()
  await choose('YAML')
  await btn('Convert').click()
  await page.locator('.steps').waitFor()
  await page.locator('pre').waitFor()
  assert.match(await page.locator('pre').innerText(), /London/)
  assert.ok(requests.some((url) => url.endsWith('/events')))
  const downloaded = page.waitForEvent('download')
  await btn('Download').click()
  assert.equal((await downloaded).suggestedFilename(), 'data.yaml')
  if (process.env.SCREENSHOT_DIR)
    await page.screenshot({
      path: process.env.SCREENSHOT_DIR + '/result.png',
      fullPage: true,
      animations: 'disabled',
    })
  await btn('Reset').click()
  if (!process.env.NO_OFFICE) {
    await page
      .locator('input[type=file]')
      .setInputFiles(fileURLToPath(new URL('./sample.docx', import.meta.url)))
    await page.locator('.file-list').waitFor()
    await choose('PNG')
    assert.match(await page.locator('.flow').innerText(), /LibreOffice/)
    await btn('Convert').click()
    await page.locator('.result img').waitFor()
    await btn('Reset').click()
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.drop').waitFor()
  if (process.env.SCREENSHOT_DIR)
    await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/mobile.png', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.deepEqual(errors, [])
  console.log('Chromium workbench, route, download, mobile layout and local mode passed')
} finally {
  await browser.close()
}
