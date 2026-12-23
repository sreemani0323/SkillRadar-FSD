import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const addSkill = async (page: Page, text: string) => { await page.getByRole('combobox', { name: 'Skills you have' }).fill(text); await page.keyboard.press('Enter') }
const email = () => `e2e-${Math.random().toString(36).slice(2)}@example.com`

/** The smallest valid PDF that contains some text. */
function pdf(text: string) {
  const stream = `BT /F1 12 Tf 40 700 Td (${text}) Tj ET`
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let out = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return at })
  const xref = out.length
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(out, 'latin1')
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('plans a route from typed skills and remembers them', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /An example/ })).toBeVisible()
  await addSkill(page, 'postgres')
  await expect(page.getByRole('heading', { name: /strong match|Your route/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove PostgreSQL' })).toBeVisible()
  await page.getByRole('button', { name: 'I know this' }).first().click()
  await expect(page.locator('.chip')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('.chip')).toHaveCount(2)
})

test('accepts a pasted list of skills', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('combobox', { name: 'Skills you have' })
  const paste = (text: string) => box.evaluate((el, t) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', t)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, text)
  await box.fill('Python, React, SQL, Basket weaving')
  await expect(page.locator('.chip')).toHaveCount(3)
  await expect(box).toHaveValue('')
  await expect(page.getByText('doesn’t track “Basket weaving” yet')).toBeVisible()
  await paste('Docker\nGit\nReact')
  await expect(page.locator('.chip')).toHaveCount(5)
  // What a phone keyboard does: the comma arrives as text, with no keydown.
  await box.fill('postg')
  await box.fill('postg,')
  await expect(page.getByRole('button', { name: 'Remove PostgreSQL' })).toBeVisible()
})

test('reads a résumé PDF without uploading it', async ({ page }) => {
  const posts: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.postData() ?? '') })
  await page.goto('/')
  await page.getByLabel('Résumé file').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: pdf('Zyxwvut Sharma. Built web apps in React and Node.js with Docker on AWS') })
  await expect(page.getByText('Added 4 from cv.pdf')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Node.js' })).toBeVisible()
  expect(posts.join()).not.toContain('Zyxwvut')
  await page.getByLabel('Résumé file').setInputFiles({ name: 'cv.png', mimeType: 'image/png', buffer: Buffer.from('x') })
  await expect(page.getByText('Choose a PDF or a text file.')).toBeVisible()
})

test('finds a job, explains the match, and tracks it in one click', async ({ page }) => {
  await page.goto('/')
  await addSkill(page, 'typescript')
  await page.goto('/jobs')
  await page.getByRole('searchbox').fill('frontend')
  await page.getByRole('link', { name: /Frontend Developer/ }).click()
  await expect(page.getByRole('heading', { name: 'You cover 33% of what it asks for' })).toBeVisible()
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined()
  await page.getByRole('button', { name: 'Track this job' }).click()
  await page.getByRole('link', { name: 'In your tracker' }).click()
  await page.getByLabel('Stage for Frontend Developer').selectOption('interview')
  await expect(page.getByRole('region', { name: 'Interview' }).getByText('Frontend Developer')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('region', { name: 'Interview' }).getByText('Frontend Developer')).toBeVisible()
  // A guest who registers keeps everything.
  await page.getByRole('link', { name: 'Save guest work' }).click()
  await page.getByLabel('Name').fill('Asha Rao')
  await page.getByLabel('Email').fill(email())
  await page.getByLabel('Password').fill('correct horse')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('button', { name: 'Sign out Asha' })).toBeVisible()
  await page.goto('/tracker')
  await expect(page.getByRole('region', { name: 'Interview' }).getByText('Frontend Developer')).toBeVisible()
})

test('drags a card and edits notes', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones use the stage menu')
  await page.goto('/tracker')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await page.getByRole('button', { name: 'Add application' }).click()
  await page.getByLabel('Job title').fill('Graduate Engineer')
  await page.getByLabel('Company').fill('Elsewhere Ltd')
  await page.getByRole('button', { name: 'Save application' }).click()
  await page.locator('.card').dragTo(page.getByRole('region', { name: 'Offer' }))
  await expect(page.getByRole('region', { name: 'Offer' }).getByText('Graduate Engineer')).toBeVisible()
  await page.getByRole('button', { name: 'Add notes' }).click()
  await page.getByLabel('Notes for Graduate Engineer').fill('<b>Call</b> on Friday')
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && (r.request().postData() ?? '').includes('Friday'))
  await page.getByRole('button', { name: 'Save notes' }).click()
  expect((await saved).status()).toBe(200)
  await page.reload()
  await expect(page.getByText('<b>Call</b> on Friday')).toBeVisible()
})

test('creates, pauses and deletes an alert', async ({ page }) => {
  await page.goto('/alerts')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page.getByRole('heading', { name: 'Create an alert' })).toBeVisible() // the sign-up form has a Name field too
  await page.getByLabel('Name').fill('Python in Hyderabad')
  await page.getByRole('button', { name: 'Create alert' }).click()
  await expect(page.getByRole('alert')).toContainText('Choose at least one filter')
  await page.getByLabel('City').selectOption('Hyderabad')
  await page.getByRole('button', { name: 'Create alert' }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete Python in Hyderabad' }).click()
  await expect(page.getByText('Python in Hyderabad')).toHaveCount(0)
})

const READY: Record<string, string> = { '/': 'You today', '/jobs': '6 open jobs', '/jobs?q=zzz': 'No open jobs fit', '/market': 'Most requested', '/tracker': 'Continue as guest', '/alerts': 'Continue as guest', '/news': 'PostgreSQL 19', '/account': 'Create an account', '/nowhere': 'no page here' }
for (const [path, ready] of Object.entries(READY)) {
  test(`${path} is accessible and fits the screen`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByText(ready).first()).toBeVisible()
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.map((v) => `${colorScheme}: ${v.id} ${v.nodes[0]?.target}`)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'scrolls sideways').toBeLessThanOrEqual(0)
    }
  })
}

test('says what went wrong when the server is unreachable', async ({ page }) => {
  await page.route('**/api/plan', (r) => r.abort())
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server', { timeout: 15_000 })
})
