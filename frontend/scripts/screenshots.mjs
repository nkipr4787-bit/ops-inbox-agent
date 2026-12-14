import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
const dir = process.env.OUTPUT_DIR || '../docs/screenshots'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
try {
  const width = Number(process.env.WIDTH || 1440)
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    deviceScaleFactor: Number(process.env.SCALE || 2),
    reducedMotion: 'reduce',
  })
  page.on('pageerror', (e) => console.log('Page error', e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 400))
  })
  await page.goto(process.env.WEB_URL || 'http://127.0.0.1:3000')
  await page.waitForSelector('main', { timeout: 20000 })
  if (await page.locator('.offline').count())
    throw new Error('API unreachable. Check the server before capturing.')
  for (const [name, hash, selector] of [
    ['inbox', 'inbox', '.mail-item'],
    ['thread', 'thread/mail-001', '.context'],
    ['approvals', 'approvals', '.proposal'],
    ['analytics', 'analytics', '.plot'],
    ['evals', 'evals', '.table'],
    ['audit', 'audit', '.ledger'],
  ]) {
    await page.evaluate((hash) => {
      location.hash = hash
    }, hash)
    await page.waitForSelector(selector)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(160)
    console.log(
      name,
      await page.evaluate(() =>
        [...document.querySelectorAll('main,.reader,.mailbox,.context,.page')].map((el) => [
          el.className,
          el.scrollWidth - el.clientWidth,
        ]),
      ),
    )
    await page.screenshot({ path: dir + '/' + name + '.png' })
  }
} finally {
  await browser.close()
}
