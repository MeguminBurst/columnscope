import { launch } from '../scripts/chrome.mjs'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
mkdirSync('artifacts', { recursive: true })
const browser = await launch()
try {
  const page = await browser.newPage({ viewport: { width: 1360, height: 930 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const url = new URL('../dist/ColumnScope.html', import.meta.url).href
  await page.context().setOffline(true)
  await page.goto(url)
  await page.waitForSelector('.data')
  page.setDefaultTimeout(4000)
  await page.screenshot({ path: 'artifacts/demo.png' })

  assert.equal(await page.locator('.data').count(), 7)
  await page.check('#filter')
  assert.equal(await page.locator('.data').count(), 3)
  const upload = (s) =>
    page.setInputFiles('#file', { name: 'local.csv', mimeType: 'text/csv', buffer: Buffer.from(s) })
  await upload('id;value\n001;1\n002;2\n003;3')
  await page.waitForFunction(() => document.getElementById('name').innerText === 'local.csv')
  assert.equal(await page.locator('.data').count(), 2)
  await page.locator('.data').last().click()
  assert.match(await page.innerText('#detail'), /平均|均值/)
  await upload('abc,"oops')
  await page.waitForFunction(() => document.getElementById('status').innerText.includes('失败'))
  assert.equal(await page.locator('.data').count(), 2)
  const download = page.waitForEvent('download')
  await page.click('#export')
  assert.equal((await download).suggestedFilename(), 'columnscope.json')
  await page.click('#reset')
  await page.waitForFunction(() => document.querySelectorAll('.data').length === 7)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await page.waitForSelector('.data')
  await page.screenshot({ path: 'artifacts/mobile.png' })
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    'mobile overflow',
  )
  assert.deepEqual(errors, [])
  console.log('Browser checks passed')
} finally {
  await browser.close()
}
