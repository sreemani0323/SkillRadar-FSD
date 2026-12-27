import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const addSkill = async (page: Page, text: string) => { await page.getByRole('combobox', { name: 'Add another skill' }).fill(text); await page.keyboard.press('Enter') }
const mine = (page: Page) => page.getByRole('group', { name: 'Your skills' }).getByRole('button', { pressed: true })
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

async function scan(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.map((v) => `${v.id} ${v.nodes[0]?.target}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'scrolls sideways').toBeLessThanOrEqual(0)
}

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('answers typed skills and remembers them', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /none filled in yet/ })).toBeVisible()
  await addSkill(page, 'postgres')
  await expect(page.getByRole('heading', { name: /^Learn next/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'PostgreSQL', pressed: true })).toBeVisible()
  await page.getByRole('button', { name: 'I know this already' }).click()
  await expect(mine(page)).toHaveCount(2)
  await page.reload()
  await expect(mine(page)).toHaveCount(2)
})

test('accepts a pasted list of skills', async ({ page }) => {
  await page.goto('/')
  const box = page.getByRole('combobox', { name: 'Add another skill' })
  const paste = (text: string) => box.evaluate((el, t) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', t)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  }, text)
  await box.fill('Python, React, SQL, Basket weaving')
  await expect(mine(page)).toHaveCount(3)
  await expect(box).toHaveValue('')
  await expect(page.getByText('doesn’t track “Basket weaving” yet')).toBeVisible()
  await paste('Docker\nGit\nReact')
  await expect(mine(page)).toHaveCount(5)
  // What a phone keyboard does: the comma arrives as text, with no keydown.
  await box.fill('postg')
  await box.fill('postg,')
  await expect(page.getByRole('button', { name: 'PostgreSQL', pressed: true })).toBeVisible()
})

test('reads a résumé PDF without uploading it', async ({ page }) => {
  const posts: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST') posts.push(r.postData() ?? '') })
  await page.goto('/')
  await page.getByLabel('Résumé file').setInputFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: pdf('Zyxwvut Sharma. Built web apps in React and Node.js with Docker on AWS') })
  await expect(page.getByText('Filled in 4 from cv.pdf')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Node.js', pressed: true })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'You have 1 of the 3 skills it asks for' })).toBeVisible()
  expect(await page.evaluate(() => (window as any).__xss)).toBeUndefined()
  await page.getByRole('button', { name: 'Save for later' }).click()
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
  await expect(page.getByRole('link', { name: 'Asha' })).toBeVisible()
  const code = await page.getByRole('complementary', { name: 'Recovery code' }).locator('code').innerText()
  expect(code).toMatch(/^(\w{5}-){3}\w{5}$/)
  await scan(page)
  await page.getByRole('button', { name: 'I’ve saved it' }).click()
  await expect(page.getByRole('complementary', { name: 'Recovery code' })).toHaveCount(0)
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

test('watches a search, then pauses and deletes the alert', async ({ page }) => {
  await page.goto('/jobs')
  await expect(page.getByRole('button', { name: 'Watch this search for new jobs' })).toHaveCount(0) // nothing to narrow by yet
  await page.getByText('More filters').click()
  await page.getByLabel('City').selectOption('Hyderabad')
  await page.getByRole('button', { name: 'Watch this search for new jobs' }).click()
  await page.getByRole('link', { name: 'See your alerts' }).click()
  await expect(page.getByText('New jobs, in Hyderabad')).toBeVisible()
  await scan(page)
  await page.getByRole('button', { name: 'Pause' }).click()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
  await page.getByRole('button', { name: 'Delete New jobs, in Hyderabad' }).click()
  await expect(page.getByRole('heading', { name: 'You aren’t watching anything yet' })).toBeVisible()
})

test('checks a pasted posting without uploading it, and tracks it', async ({ page }) => {
  const sent: string[] = []
  page.on('request', (r) => { if (r.method() === 'POST') sent.push(r.postData() ?? '') })
  await page.goto('/')
  await page.getByRole('button', { name: 'Java', exact: true }).click()
  await page.getByRole('link', { name: 'Check it against your skills' }).click()
  await page.getByLabel('Job description').fill('Zyxwvut Corp is hiring.\nRequirements\n- 0-2 years of experience\n- Java, SQL and Git\nNice to have\n- Docker')
  await expect(page.getByRole('heading', { name: 'You have 1 of the 4 skills it asks for' })).toBeVisible()
  await expect(page.getByText('within reach for someone starting out')).toBeVisible()
  await page.getByRole('button', { name: 'I know SQL' }).click()
  await page.getByRole('button', { name: 'I know Git' }).click()
  await expect(page.getByText('Strong fit')).toBeVisible()
  await scan(page)
  await page.getByLabel('Job title').fill('Trainee Engineer')
  await page.getByLabel('Company').fill('Campus Drive Ltd')
  await page.getByRole('button', { name: 'Add to my tracker' }).click()
  await page.getByRole('link', { name: 'Open your tracker' }).click()
  await expect(page.getByRole('region', { name: 'Saved' }).getByText('Trainee Engineer')).toBeVisible()
  expect(sent.join()).not.toContain('Zyxwvut')
})

test('answers every tap without asking the server', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: /none filled in yet/ })).toBeVisible()
  await page.waitForLoadState('networkidle')
  const calls: string[] = []
  page.on('request', (r) => { if (r.url().includes('/api/')) calls.push(r.url()) })
  for (const s of ['Python', 'SQL', 'Git']) await page.getByRole('button', { name: s, exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Learn next/ })).toBeVisible()
  await page.getByRole('link', { name: 'Demand' }).click()
  await expect(page.getByText(/You have \d+ of the top/)).toBeVisible()
  expect(calls).toEqual([])
})

test('recovers an account with its code, then deletes it', async ({ page }) => {
  const address = email()
  await page.goto('/account')
  await page.getByLabel('Name').fill('Ravi')
  await page.getByLabel('Email').fill(address)
  await page.getByLabel('Password').fill('correct horse')
  await page.getByRole('button', { name: 'Create account' }).click()
  const box = page.getByRole('complementary', { name: 'Recovery code' })
  const code = await box.locator('code').innerText()
  await box.getByRole('button', { name: 'I’ve saved it' }).click()
  await scan(page)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'I already have an account' }).click()
  await page.getByRole('button', { name: 'I forgot my password' }).click()
  await page.getByLabel('Email').fill(address)
  await page.getByLabel('Recovery code').fill(code)
  await page.getByLabel('New password').fill('a new password')
  await page.getByRole('button', { name: 'Set password' }).click()
  await expect(page.getByRole('heading', { name: 'Ravi' })).toBeVisible()
  await expect(box.locator('code')).not.toHaveText(code)
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()
})

const READY: Record<string, string> = { '/': 'none filled in yet', '/jobs': '6 open jobs', '/jobs?q=zzz': 'No open jobs fit', '/market': 'Most requested', '/check': 'Paste it here', '/privacy': 'no tracking', '/tracker': 'Continue as guest', '/alerts': 'Continue as guest', '/account': 'Create an account', '/nowhere': 'no page here' }
for (const [path, ready] of Object.entries(READY)) {
  test(`${path} is accessible and fits the screen`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByText(ready).first()).toBeVisible()
    await scan(page)
  })
}

test('stays light for people whose device is dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(page.getByRole('combobox', { name: 'Add another skill' })).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

test('ignores a broken or edited link', async ({ page }) => {
  await page.goto('/jobs?level=wizard&family=toString&skill=cobol&page=-4&days=x')
  await expect(page.getByText('6 open jobs')).toBeVisible()
  await page.goto('/jobs/999999')
  await expect(page.getByRole('alert')).toContainText('no longer in our records')
})

test('taps fill skills in, move the chart and lead to a job', async ({ page, isMobile }) => {
  await page.goto('/')
  const python = page.getByRole('button', { name: 'Python', exact: true })
  await python.click()
  await expect(python).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'SQL', exact: true }).click()
  await page.getByRole('button', { name: 'Preview it on the chart' }).click()
  await expect(page.getByRole('button', { name: 'Stop preview' })).toBeVisible()
  await expect(page.getByText(/^Yellow bubbles are jobs/)).toBeVisible()
  await scan(page)
  if (isMobile) await page.locator('.dot').first().tap()
  else await page.locator('.dot').first().hover()
  const link = page.locator('.field-note a')
  await expect(link).toBeVisible()
  const title = await link.innerText()
  if (isMobile) await link.click()
  else await page.locator('.dot').first().click()
  await expect(page.getByRole('article').getByRole('heading', { name: title })).toBeVisible()
  await scan(page)
})

test('asks whether you applied, and marks a skill you already have', async ({ page, context }) => {
  await page.goto('/jobs')
  await page.getByRole('link', { name: /Frontend Developer/ }).click()
  await page.getByRole('button', { name: /^I know / }).first().click()
  await expect(page.getByRole('heading', { name: /^You have [1-9]/ })).toBeVisible()
  await context.route((u) => u.hostname !== '127.0.0.1', (r) => r.fulfill({ body: 'elsewhere' }))
  const opened = context.waitForEvent('page')
  await page.getByRole('link', { name: /^Apply at/ }).click()
  await (await opened).close()
  await page.getByRole('button', { name: 'Yes, track it' }).click()
  await page.getByRole('link', { name: 'In your tracker' }).click()
  await expect(page.getByRole('region', { name: 'Applied' }).getByText('Frontend Developer')).toBeVisible()
  await expect(page.getByText('You’ve applied to 1 job.')).toBeVisible()
})

test('shows a first save even when an older read of the tracker arrives after it', async ({ page }) => {
  await page.goto('/jobs')
  await page.getByRole('link', { name: /Frontend Developer/ }).click()
  await expect(page.getByRole('button', { name: 'Save for later' })).toBeVisible()
  let readBeforeSave = () => {}, saved = () => {}
  const stale = new Promise<void>((r) => { readBeforeSave = r }), done = new Promise<void>((r) => { saved = r })
  let reads = 0
  await page.route('**/api/applications', async (route) => {
    if (route.request().method() === 'POST') { await stale; const response = await route.fetch(); await route.fulfill({ response }); saved(); return }
    const response = await route.fetch()
    if (reads++ === 0) { readBeforeSave(); await done; await new Promise((r) => setTimeout(r, 300)) }
    await route.fulfill({ response }).catch(() => {}) // the page may have given up on it, which is the point
  })
  await page.getByRole('button', { name: 'Save for later' }).click()
  await expect(page.getByRole('link', { name: 'In your tracker' })).toBeVisible()
})

test('says what went wrong when the server is unreachable', async ({ page }) => {
  await page.route('**/api/catalog', (r) => r.abort())
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server', { timeout: 15_000 })
})

test('marks old postings, ranks them lower and hides them on request', async ({ page }) => {
  const age = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
  await page.route('**/api/catalog*', async (route) => {
    const response = await route.fetch(), body = await response.json()
    for (const j of body.jobs) if (j.title === 'SDE I') j.postedAt = age(200)
    await route.fulfill({ response, json: body })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Java', exact: true }).click()
  await addSkill(page, 'spring boot')
  await addSkill(page, 'mysql')
  await expect(page.getByText(/posted over 3 months ago and may be filled/)).toBeVisible()
  await scan(page)
  await page.goto('/jobs')
  const row = page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'SDE I', exact: true }) })
  await expect(row.getByText('May be filled')).toBeVisible()
  await scan(page)
  await page.getByRole('button', { name: 'Hide it' }).click()
  await expect(page.getByText('5 open jobs')).toBeVisible()
  await expect(row).toHaveCount(0)
})
