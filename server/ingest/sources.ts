import { classifyFamily, classifyLevel, htmlToText, parseLocation } from '../../shared/extract'

/** What every job board is reduced to before anything else looks at it. */
export interface RawJob { externalId: string; title: string; location: string; remote: boolean; url: string; text: string; postedAt: string; entry?: 'intern' | 'fresher' }
export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'eightfold'
export interface Board { ats: Ats; token: string; slug: string; name: string; /** Keep only jobs asking for up to 3 years, or not saying. */ early?: boolean }

const b = (ats: Ats, token: string, name: string, slug = token): Board => ({ ats, token, name, slug })
/** Companies that hire in India and let anyone read their openings: a documented public API or, for Eightfold, an API their robots.txt opens to all. */
export const BOARDS: Board[] = [
  b('greenhouse', 'razorpaysoftwareprivatelimited', 'Razorpay', 'razorpay'), b('greenhouse', 'groww', 'Groww'),
  b('greenhouse', 'inmobi', 'InMobi'), b('greenhouse', 'glance', 'Glance'), b('greenhouse', 'sigmoid', 'Sigmoid'),
  b('greenhouse', 'hackerrank', 'HackerRank'), b('greenhouse', 'stripe', 'Stripe'), b('greenhouse', 'databricks', 'Databricks'),
  b('greenhouse', 'mongodb', 'MongoDB'), b('greenhouse', 'okta', 'Okta'), b('greenhouse', 'zscaler', 'Zscaler'),
  b('greenhouse', 'purestorage', 'Pure Storage'), b('greenhouse', 'rubrik', 'Rubrik'), b('greenhouse', 'gitlab', 'GitLab'),
  b('greenhouse', 'fivetran', 'Fivetran'), b('greenhouse', 'sumologic', 'Sumo Logic'), b('greenhouse', 'twilio', 'Twilio'),
  b('greenhouse', 'commvault', 'Commvault'), b('greenhouse', 'elastic', 'Elastic'), b('greenhouse', 'toast', 'Toast'),
  b('greenhouse', 'anthropic', 'Anthropic'), b('greenhouse', 'turing', 'Turing'), b('greenhouse', 'datadog', 'Datadog'),
  b('greenhouse', 'druva', 'Druva'), b('greenhouse', 'newrelic', 'New Relic'), b('greenhouse', 'coinbase', 'Coinbase'),
  b('greenhouse', 'samsara', 'Samsara'), b('greenhouse', 'roku', 'Roku'), b('greenhouse', 'observeai', 'Observe.AI'),
  b('greenhouse', 'figma', 'Figma'), b('greenhouse', 'airbnb', 'Airbnb'),
  b('lever', 'paytm', 'Paytm'), b('lever', 'meesho', 'Meesho'), b('lever', 'cred', 'CRED'), b('lever', 'hevodata', 'Hevo Data'),
  b('lever', 'zeta', 'Zeta'), b('lever', 'mindtickle', 'Mindtickle'), b('lever', 'jumpcloud', 'JumpCloud'),
  b('lever', 'nium', 'Nium'), b('lever', 'fampay', 'FamPay'), b('lever', 'coupa', 'Coupa'), b('lever', 'netomi', 'Netomi'),
  b('ashby', 'sarvam', 'Sarvam AI'), b('ashby', 'openai', 'OpenAI'), b('ashby', 'atlan', 'Atlan'),
  b('ashby', 'smallest', 'Smallest.ai'), b('ashby', 'notion', 'Notion'),
  b('smartrecruiters', 'BoschGroup', 'Bosch', 'bosch'), b('smartrecruiters', 'Nagarro1', 'Nagarro', 'nagarro'),
  b('smartrecruiters', 'Swiggy', 'Swiggy', 'swiggy'), b('smartrecruiters', 'Freshworks', 'Freshworks', 'freshworks'),
  b('smartrecruiters', 'RenesasElectronics', 'Renesas', 'renesas'), b('smartrecruiters', 'NielsenIQ', 'NielsenIQ', 'nielseniq'),
  b('smartrecruiters', 'Intuitive', 'Intuitive', 'intuitive'), b('smartrecruiters', 'QADInc', 'QAD', 'qad'),
  b('smartrecruiters', 'Wabtec', 'Wabtec', 'wabtec'), b('smartrecruiters', 'Experian', 'Experian', 'experian'),
  b('smartrecruiters', 'Wise', 'Wise', 'wise'), b('smartrecruiters', 'AristaNetworks', 'Arista Networks', 'arista'),
  b('smartrecruiters', 'Version1', 'Version 1', 'version1'), b('smartrecruiters', 'Endava', 'Endava', 'endava'),
  b('smartrecruiters', 'Eurofins', 'Eurofins', 'eurofins'), b('smartrecruiters', 'Blend360', 'Blend360', 'blend360'),
  b('smartrecruiters', 'WesternDigital', 'Western Digital', 'westerndigital'), b('smartrecruiters', 'Continental', 'Continental', 'continental'),
  b('smartrecruiters', 'HitachiSolutions', 'Hitachi Solutions', 'hitachisolutions'), b('smartrecruiters', 'Unacademy', 'Unacademy', 'unacademy'),
  // Added for people starting out: each had an opening for 0–1 years, or at least two for up to 3 years or unstated.
  b('greenhouse', 'cloudsek', 'CloudSEK'), b('greenhouse', 'enterpret', 'Enterpret'), b('greenhouse', 'aqr', 'AQR'),
  b('greenhouse', 'anaplan', 'Anaplan'), b('greenhouse', 'imc', 'IMC Trading'), b('greenhouse', 'point72', 'Point72'),
  b('greenhouse', 'cloudflare', 'Cloudflare'), b('greenhouse', 'alphasense', 'AlphaSense'), b('greenhouse', 'gleanwork', 'Glean', 'glean'),
  b('greenhouse', 'towerresearchcapital', 'Tower Research Capital', 'towerresearch'), b('greenhouse', 'smartsheet', 'Smartsheet'),
  b('greenhouse', 'showpad', 'Showpad'), b('greenhouse', 'nasuni', 'Nasuni'), b('greenhouse', '66degrees', '66degrees'),
  b('lever', 'Wayground', 'Wayground', 'wayground'), b('lever', 'gohighlevel', 'HighLevel', 'highlevel'),
  b('lever', 'safe', 'Safe Security', 'safesecurity'), b('lever', 'extremenetworks', 'Extreme Networks'),
  b('ashby', 'aiprise', 'AiPrise'), b('ashby', 'lyzr', 'Lyzr'), b('ashby', 'uptimeai', 'UptimeAI'), b('ashby', 'bolna', 'Bolna'),
  b('smartrecruiters', 'PHONEPELIMITED', 'PhonePe', 'phonepe'), b('smartrecruiters', 'Ixigo', 'ixigo', 'ixigo'),
  b('smartrecruiters', 'Sutherland', 'Sutherland', 'sutherland'), b('greenhouse', 'deepintent', 'DeepIntent'), b('ashby', 'cerebras', 'Cerebras'),
  // Large campus recruiters. Most of their jobs are senior ones that would bury the beginner ones, so those are left out. Microsoft and Qualcomm are missing because they refuse after a few requests.
  ...([['paypal', 'PayPal'], ['ericsson', 'Ericsson'], ['nvidia', 'NVIDIA']] as const)
    .map(([token, name]) => ({ ...b('eightfold', token, name), early: true })),
]

type OnePage = Exclude<Ats, 'smartrecruiters' | 'eightfold'>
const URLS: Record<OnePage, (t: string) => string> = {
  greenhouse: (t) => `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`,
  lever: (t) => `https://api.lever.co/v0/postings/${t}?mode=json`,
  ashby: (t) => `https://api.ashbyhq.com/posting-api/job-board/${t}`,
}

const PARSERS: Record<OnePage, (body: any) => RawJob[]> = {
  greenhouse: (body) => body.jobs.map((j: any) => ({
    externalId: String(j.id), title: j.title.trim(), url: j.absolute_url, text: htmlToText(j.content ?? ''),
    location: [j.location?.name, ...(j.offices ?? []).map((o: any) => o.location ?? o.name)].filter(Boolean).join('; '),
    remote: /remote/i.test(j.location?.name ?? ''), postedAt: j.first_published ?? j.updated_at,
  })),
  lever: (body) => body.map((j: any) => ({
    externalId: j.id, title: j.text.trim(), url: j.hostedUrl,
    text: [htmlToText(j.description ?? ''), ...(j.lists ?? []).map((l: any) => `${htmlToText(l.text)}\n${htmlToText(l.content)}`), htmlToText(j.additional ?? '')].join('\n\n').trim(),
    location: [...new Set([j.categories?.location, ...(j.categories?.allLocations ?? []), j.country === 'IN' ? 'India' : ''])].filter(Boolean).join('; '),
    remote: j.workplaceType === 'remote', postedAt: new Date(j.createdAt).toISOString(),
  })),
  ashby: (body) => body.jobs.filter((j: any) => j.isListed !== false).map((j: any) => ({
    externalId: j.id, title: j.title.trim(), url: j.jobUrl, text: htmlToText(j.descriptionHtml ?? ''),
    location: [...new Set([j.location, j.address?.postalAddress?.addressCountry, ...(j.secondaryLocations ?? []).map((l: any) => l.location)])].filter(Boolean).join('; '),
    remote: Boolean(j.isRemote), postedAt: j.publishedAt,
  })),
}

/** With `insist: false`, being told to slow down is final instead of a reason to try again. */
export type Fetcher = (url: string, options?: { insist: boolean }) => Promise<any>

/** Retries transient failures with backoff. A 4xx other than 429 won't fix itself, so it fails at once. */
export const fetchJson: Fetcher = async (url, { insist } = { insist: true }) => {
  for (let attempt = 0; ; attempt++) {
    let failure: Error
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(25_000), headers: { accept: 'application/json' } })
      if (res.ok) return await res.json()
      failure = Object.assign(new Error(`HTTP ${res.status}`), { status: res.status })
      if (res.status < 500 && !(insist && res.status === 429)) throw Object.assign(failure, { permanent: true })
    } catch (e) {
      failure = e as Error
      if ((failure as any).permanent) throw failure
    }
    if (attempt === 2) throw failure
    await new Promise((r) => setTimeout(r, 500 * 2 ** attempt + Math.random() * 250))
  }
}

export interface BoardResult { fetched: number; jobs: RawJob[]; /** Listed postings we already hold, so didn't download again. */ unchanged: string[] }

/**
 * SmartRecruiters lists postings without their text, so each one costs another request. Titles are
 * checked first and postings we already hold are skipped, which makes daily runs cheap.
 */
async function fetchSmartRecruiters(token: string, fetcher: Fetcher, known: ReadonlySet<string>): Promise<BoardResult> {
  const base = `https://api.smartrecruiters.com/v1/companies/${token}/postings`
  const listed: any[] = []
  for (let offset = 0; ; offset += 100) {
    const page = await fetcher(`${base}?country=in&limit=100&offset=${offset}`) as any
    listed.push(...page.content)
    if (!page.content.length || listed.length >= page.totalFound) break
  }
  const tech = listed.filter((p) => classifyFamily(p.name))
  const queue = tech.filter((p) => !known.has(p.id))
  const jobs: RawJob[] = []
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const d = await fetcher(`${base}/${p.id}`) as any
      const s = d.jobAd?.sections ?? {}
      const part = (k: string, heading: string) => s[k]?.text ? `${heading}\n${htmlToText(s[k].text)}` : ''
      const entry = ({ internship: 'intern', entry_level: 'fresher' } as const)[p.experienceLevel?.id as 'internship']
      jobs.push({
        externalId: p.id, title: p.name.trim(), url: d.postingUrl ?? `https://jobs.smartrecruiters.com/${token}/${p.id}`,
        text: [part('companyDescription', 'About us'), part('jobDescription', 'The role'), part('qualifications', 'Qualifications'), part('additionalInformation', 'Additional information')].filter(Boolean).join('\n\n'),
        location: `${p.location?.city ?? ''}; India`, remote: Boolean(p.location?.remote), postedAt: p.releasedDate, ...(entry ? { entry } : {}),
      })
    }
  }))
  return { fetched: listed.length, jobs, unchanged: tech.filter((p) => known.has(p.id)).map((p) => p.id) }
}

/** Eightfold refuses fast readers across all its boards, so they take turns, slowly, and all stop once it says no. */
export interface Lane { gapMs: number; board: Promise<unknown>; refused?: string }
export const newLane = (gapMs = 3000): Lane => ({ gapMs, board: Promise.resolve() })
async function ask(lane: Lane, fetcher: Fetcher, url: string): Promise<any> {
  if (lane.refused) throw new Error(`Skipped: Eightfold answered ${lane.refused} earlier in this run`)
  try { return await fetcher(url, { insist: false }) } catch (e) {
    if ([403, 429].includes((e as any).status)) lane.refused = (e as Error).message
    throw e
  } finally { if (!lane.refused) await new Promise((r) => setTimeout(r, lane.gapMs)) }
}

/** Lists ten postings at a time, without their text. Senior titles are dropped before asking for it. */
async function fetchEightfold(token: string, fetcher: Fetcher, known: ReadonlySet<string>, lane: Lane): Promise<BoardResult> {
  const api = `https://${token}.eightfold.ai/api/pcsx`, domain = `${token}.com`
  const listed = new Map<string, any>()
  let total = 1
  for (let start = 0; start < total; start += 10) {
    const { data } = await ask(lane, fetcher, `${api}/search?domain=${domain}&query=&location=India&start=${start}`)
    total = data.count
    for (const p of data.positions) listed.set(String(p.id), p)
    if (!data.positions.length) break
  }
  // A short list would close jobs that are still open. A few repeats are normal, as postings move between pages.
  if (total && listed.size < total * 0.9) throw new Error(`Only ${listed.size} of ${total} postings were listed`)
  const place = (p: any) => (p.locations ?? []).join('; ')
  const wanted = [...listed].filter(([, p]) => classifyFamily(p.name) && classifyLevel(p.name, null) !== 'senior' && parseLocation(place(p)).india)
  const jobs: RawJob[] = []
  for (const [id, p] of wanted) {
    if (known.has(id)) continue
    let data: any
    try { ({ data } = await ask(lane, fetcher, `${api}/position_details?position_id=${id}&domain=${domain}&hl=en`)) } catch (e) {
      if (lane.refused && jobs.length) break // Keep what was read. Tomorrow's run picks up the rest.
      throw e
    }
    jobs.push({
      externalId: id, title: p.name.trim(), url: data.publicUrl ?? `https://${token}.eightfold.ai/careers/job/${id}`, text: htmlToText(data.jobDescription ?? ''),
      location: place(p), remote: p.workLocationOption === 'remote', postedAt: new Date(p.postedTs * 1000).toISOString(),
    })
  }
  // Anything listed but not read this time is still open, whether it was known or the reading was cut short.
  const read = new Set(jobs.map((j) => j.externalId))
  return { fetched: listed.size, jobs, unchanged: wanted.map(([id]) => id).filter((id) => !read.has(id)) }
}

export async function fetchBoard(board: Board, fetcher: Fetcher, known: ReadonlySet<string> = new Set(), lane = newLane()): Promise<BoardResult> {
  if (board.ats === 'eightfold') {
    const turn = lane.board.then(() => fetchEightfold(board.token, fetcher, known, lane))
    lane.board = turn.catch(() => {})
    return turn
  }
  if (board.ats === 'smartrecruiters') return fetchSmartRecruiters(board.token, fetcher, known)
  const jobs = PARSERS[board.ats](await fetcher(URLS[board.ats](board.token)))
  return { fetched: jobs.length, jobs, unchanged: [] }
}
