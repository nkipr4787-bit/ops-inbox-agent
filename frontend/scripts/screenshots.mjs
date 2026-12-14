import { chromium } from 'playwright-core'
import { mkdir, copyFile } from 'node:fs/promises'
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
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.log(msg.text().slice(0, 400))
  })
  await page.goto(process.env.WEB_URL || 'http://127.0.0.1:3000')
  await page.waitForSelector('main', { timeout: 20000 })
  if (await page.locator('.offline').count())
    throw new Error('API unreachable. Check the server before capturing.')
  for (const [name, hash, selector] of [
    ['inbox', 'inbox', '.mail-item'],
    ['thread', 'thread/mail-001', '.full .agent-trace[open] li:nth-child(6)'],
    ['guardrail', 'thread/mail-026', '.blocked + .agent-trace[open] .flagged'],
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
    if (errors.length) throw new Error(errors.join('\n'))
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll('main,.reader,.paper,.mailbox,.context,.page,.sidebar')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.tagName),
    )
    if (overflow.length) throw new Error(name + ' overflows in ' + overflow.join(', '))
    console.log('Capturing', name)
    await page.screenshot({ path: dir + '/' + name + '.png' })
  }
  await copyFile(dir + '/inbox.png', dir + '/hero.png')
} finally {
  await browser.close()
}
