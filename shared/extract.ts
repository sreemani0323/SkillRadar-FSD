import { MIN_UNITS } from './match'
import { SKILLS, type Family, type Level } from './taxonomy'

/** A skill found in a posting. Rows sharing a `grp` are alternatives: "Java, Python or Go". */
export interface JobSkill { slug: string; required: boolean; grp: number | null }

const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')
const MATCHERS = SKILLS.map((k) => {
  if (k.pattern) return { skill: k, re: new RegExp(k.pattern.source, k.pattern.flags) }
  const terms = [k.name, ...k.aliases].sort((a, b) => b.length - a.length).map(esc)
  return { skill: k, re: new RegExp(`(?<![\\w+#.])(?:${terms.join('|')})(?![\\w+#])`, 'gi') }
})

/** Every distinct skill mentioned in free text. Used for résumés and search queries. */
export function findSkills(text: string): string[] {
  return MATCHERS.filter(({ re }) => { re.lastIndex = 0; return re.test(text) }).map(({ skill }) => skill.slug)
}

/** Resolves what someone typed ("k8s", "python") to one skill, or nothing. */
export function resolveSkill(term: string): string | undefined {
  const t = term.trim().toLowerCase()
  return SKILLS.find((k) => k.slug === t || k.name.toLowerCase() === t || k.aliases.includes(t))?.slug
}

/** Reads a typed list such as "Python, React and SQL". Only exact names count; the rest come back as `unknown`. */
export function parseSkillList(text: string): { slugs: string[]; unknown: string[] } {
  const slugs = new Set<string>(), unknown: string[] = []
  for (const raw of text.split(/[,;\r\n]+/)) {
    const part = raw.trim().replace(/^and\s+/i, '')
    if (!part) continue
    for (const name of resolveSkill(part) ? [part] : part.split(/\s+and\s+/i)) {
      const slug = resolveSkill(name)
      if (slug) slugs.add(slug)
      else unknown.push(name)
    }
  }
  return { slugs: [...slugs], unknown }
}

type Section = 'body' | 'duties' | 'required' | 'preferred' | 'ignore'
const PREFERRED = /nice[- ]to[- ]have|good[- ]to[- ]have|great[- ]to[- ]have|preferred|bonus|brownie|(?:is|are|be|would be) (?:a |an )?(?:big |huge |strong |added |definite )?(?:plus|advantage)|\bplus(?:es)?\s*[:.)]?$/i
const IGNORE = /^(?:about (?!the (?:role|job|position|team))|who we are|our (?:story|mission|culture|values|benefits)|benefits|perks|what we offer|why (?:join|work|you)|equal (?:opportunity|employment)|compensation|life at|diversity|privacy|disclaimer)/i
const REQUIRED = /requirement|qualification|must[- ]have|what (?:you|we)(?:['’]ll| will)? (?:need|bring|look|are looking|expect)|what we(?:['’]re| are) looking|who you are|you have|you should|skills|about you|experience/i
const DUTIES = /responsibilit|what you|the role|the job|your role|role overview|day[- ]to[- ]day/i
const isHeading = (line: string) => line.length <= 70 && !/^[-•*]/.test(line) && !/[.,;]$/.test(line) && line.split(/\s+/).length <= 10

// Some boards strip line breaks, leaving "…using C#.Good to have:Angular". Unsplit, a whole paragraph reads as one
// sentence, and a single "e.g." in it turns every skill into "any one of these will do".
const GLUED = /(?<=[A-Za-z\d)%#+][.;:!?])(?<!\b(?:e\.g|i\.e)\.)(?=[A-Z][A-Za-z]*[\s,'’:-])(?!(?:JS|Js|NET|Net|IO|Io|AI)\b)/g

/** Splits a posting into lines, each labelled by the kind of section it sits in. */
export function sections(text: string): { line: string; section: Section }[] {
  let current: Section = 'body'
  const out: { line: string; section: Section }[] = []
  for (const raw of text.replace(GLUED, '\n').split('\n')) {
    const line = raw.trim()
    if (!line) continue
    if (isHeading(line)) {
      if (PREFERRED.test(line)) current = 'preferred'
      else if (IGNORE.test(line)) current = 'ignore'
      else if (REQUIRED.test(line)) current = 'required'
      else if (DUTIES.test(line)) current = 'duties'
    }
    out.push({ line, section: current })
  }
  return out
}

const ALTERNATIVES = /\bor\b|\bone of\b|\bany of\b|\bsuch as\b|\be\.g\b|\blike\b|\beither\b|\bsimilar\b|\bequivalent\b/i

/** How firmly a posting asks for a skill. Earlier beats later when it's mentioned more than once. */
const TIERS = ['required', 'preferred', 'mentioned'] as const
type Tier = (typeof TIERS)[number]

/**
 * Reads skills from a posting, separating must-haves, nice-to-haves and either/or lists.
 *
 * A posting's own requirements list is the authority. Skills that only turn up in the company pitch or the
 * duties are must-haves just when there is no such list, or it names too little to judge a match by.
 * A skill in the title is always a must-have: nobody fits "C# & Angular Developer" without C# or Angular.
 */
export function extractJobSkills(text: string, company = '', title = ''): JobSkill[] {
  const found = new Map<string, { tier: Tier; grp: number | null; titled?: true }>()
  let nextGroup = 1
  const own = company.toLowerCase()
  const inTitle = findSkills(title).map((s) => SKILLS.find((k) => k.slug === s)!).filter((k) => k.name.toLowerCase() !== own)
  for (const group of Map.groupBy(inTitle, (k) => k.category).values()) {
    const grp = group.length > 1 && /\bor\b|\//i.test(title) ? nextGroup++ : null
    for (const { slug } of group) found.set(slug, { tier: 'required', grp, titled: true })
  }
  for (const { line, section } of sections(text)) {
    if (section === 'ignore') continue
    // Sentence granularity keeps an "or" in one sentence from loosening its neighbours.
    for (const sentence of line.split(/(?<=[.;])\s+(?=[A-Z])/)) {
      const hits = MATCHERS.filter(({ skill, re }) => {
        // MongoDB's own postings all say "MongoDB"; only believe it in a requirements section.
        if (own && skill.name.toLowerCase() === own && section === 'body') return false
        re.lastIndex = 0
        return re.test(sentence)
      }).map(({ skill }) => skill)
      if (!hits.length) continue
      const tier: Tier = section === 'preferred' || PREFERRED.test(sentence) ? 'preferred' : section === 'required' ? 'required' : 'mentioned'
      const byCategory = Map.groupBy(hits, (k) => k.category)
      for (const group of byCategory.values()) {
        const grp = group.length > 1 && ALTERNATIVES.test(sentence) ? nextGroup++ : null
        for (const { slug } of group) {
          const prev = found.get(slug)
          // Within a tier, a standalone mention wins over an either/or one.
          if (prev?.titled && tier === 'required') delete prev.titled // the requirements list asks for it as well
          if (!prev || TIERS.indexOf(tier) < TIERS.indexOf(prev.tier)) found.set(slug, { tier, grp })
          else if (tier === prev.tier && grp === null) prev.grp = null
        }
      }
    }
  }
  // A group reduced to one member is no longer a choice.
  const sizes = new Map<number, number>()
  for (const f of found.values()) if (f.grp !== null) sizes.set(f.grp, (sizes.get(f.grp) ?? 0) + 1)
  for (const f of found.values()) if (f.grp !== null && sizes.get(f.grp) === 1) f.grp = null
  const listed = new Set([...found].filter(([, f]) => f.tier === 'required' && !f.titled).map(([slug, f]) => f.grp ?? slug)).size
  return [...found].map(([slug, { tier, grp }]) => ({ slug, grp, required: tier === 'required' || (tier === 'mentioned' && listed < MIN_UNITS) }))
}

const YEARS = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*)?(?:years?|yrs?)\b/gi

/** Minimum and maximum years of experience asked for, or null when the posting doesn't say. */
export function extractYears(text: string): { min: number; max: number | null } | null {
  const hits: { min: number; max: number | null; strong: boolean }[] = []
  for (const { line, section } of sections(text)) {
    if (section === 'ignore') continue
    for (const m of line.matchAll(YEARS)) {
      const min = Number(m[1]); const max = m[2] ? Number(m[2]) : null
      if (min > 20 || (max !== null && max < min)) continue
      const around = line.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80)
      if (!/experience|exp\b|engineer|develop|build|work|background|hands-on|professional/i.test(around)) continue
      if (/\b(?:for|over|past|last|founded|history|within|in) (?:the )?(?:past |last |over )?$/i.test(line.slice(Math.max(0, m.index - 14), m.index)) && !/experience/i.test(around)) continue
      hits.push({ min, max, strong: section === 'required' })
    }
  }
  const pick = hits.find((h) => h.strong) ?? hits[0]
  return pick ? { min: pick.min, max: pick.max } : null
}

/** Title words decide first, because "Senior Engineer, 3+ years" is still a senior role. */
export function classifyLevel(title: string, minYears: number | null, entry?: 'intern' | 'fresher'): Level | null {
  if (/\bintern(?:ship)?s?\b|\btrainee\b|\bapprentice/i.test(title)) return 'intern'
  if (/\b(?:senior|sr|staff|principal|lead|manager|director|head|architect|vp|distinguished|iii|iv|sde[- ]?[34]|l[5-9])\b/i.test(title)) return 'senior'
  if (/\b(?:graduate|new grad|fresher|campus|entry[- ]level|university)\b/i.test(title) && (minYears ?? 0) <= 1) return 'fresher'
  if (minYears === null) {
    if (entry) return entry
    if (/\b(?:junior|jr|associate|(?:sde|engineer)[-, ]*(?:1|i))\b/i.test(title)) return 'fresher'
    return /\b(?:sde|engineer|mts|staff)[-, ]*(?:2|ii)\b/i.test(title) ? 'junior' : /\bengineer[-, ]*3\b/i.test(title) ? 'mid' : null
  }
  if (minYears <= 1) return 'fresher'
  if (minYears <= 2) return 'junior'
  return minYears <= 5 ? 'mid' : 'senior'
}

const FAMILY_RULES: [Family, RegExp][] = [
  ['security', /\bsecurity\b(?!.*\b(?:sales|account)\b)|\bpentest|\bsoc analyst|\bthreat|\bvulnerability/i],
  ['qa', /\bqa\b|\bquality (?:assurance|engineer)|\bsdet\b|\btest(?:ing)? (?:engineer|automation|lead)|\bautomation engineer|\bengineer.*\btest\b|\bin test\b/i],
  ['mobile', /\bandroid\b|\bios\b|\bmobile (?:engineer|developer|app)|\bflutter\b|\breact native\b/i],
  ['analytics', /\bdata analyst|\bbusiness analyst|\bproduct analyst|\banalytics\b|\bbusiness intelligence|\bbi (?:engineer|developer|analyst)|\bdecision scien/i],
  ['ml', /\bmachine learning|\bml\b|\bai\b|\bdata scien|\bdeep learning|\bnlp\b|\bcomputer vision|\bllm|\bapplied scien|\bresearch (?:engineer|scientist)|\bgenai/i],
  ['data', /\bdata ?ops\b|\bdata (?:engineer|platform|infrastructure|architect|warehouse)|\bbig data|\betl\b|\bdatabase (?:engineer|admin|reliability)|\bdba\b/i],
  ['devops', /\bdevops|\bsre\b|\bsite reliability|\bplatform engineer|\bcloud (?:engineer|architect|infra|operations)|\binfrastructure|\breliability|\brelease engineer|\bsystems? (?:engineer|admin)|\bnetwork engineer/i],
  ['fullstack', /\bfull[- ]?stack/i],
  ['frontend', /\bfront[- ]?end|\bui (?:engineer|developer)|\bweb developer|\breact(?:js)? (?:engineer|developer)/i],
  ['backend', /\bback[- ]?end|\bjava (?:engineer|developer)|\bpython (?:engineer|developer)|\bgolang|\bnode(?:\.?js)? developer|\bapi (?:engineer|developer)/i],
  ['support', /\btechnical support|\bsupport engineer|\bsolutions? engineer|\bimplementation engineer|\bcustomer (?:success |support )?engineer|\bescalation engineer|\btechnical services engineer/i],
  ['software', /\bsoftware|\bmanager, engineering\b|\bsde\b|\bsde[- ]?\d|\bdeveloper\b|\bprogrammer|\bmember of technical staff|\bmts\b|\bengineering (?:manager|lead|intern)|\btech(?:nical)? lead|\bengineer\b/i],
]
const CLEARLY_SOFTWARE = /\bsoftware|\bsde\b|\bsde[- ]?\d|\bdeveloper\b|\bprogrammer|\bmember of technical staff|\bfull[- ]?stack|\bback[- ]?end|\bfront[- ]?end|\bdata (?:engineer|scien|analyst)|\bdevops|\bsre\b|\bmachine learning|\bqa\b|\bsdet\b/i
const NOT_TECH = /\b(?:sales|account (?:executive|manager)|marketing|recruit|talent|legal|counsel|finance|accountant|payroll|hr\b|human resources|people partner|partnerships?|business development|collections?|content writer|copywriter|civil|mechanic(?:al|s)?|electrical|hardware|analog|vlsi|physical design|design verification|digital design|layout|field service|fire safety|bioanalysis|pharma|manufacturing|warehouse associate|field officer|relationship manager|audit|tax|procurement|facilities|executive assistant|customer success manager|product (?:manager|management|marketing)|program manager|designer)\b/i

/** True when a title could just as well be a hardware or lab job. */
export const isVagueTitle = (title: string) => !CLEARLY_SOFTWARE.test(title)

/** The role family for a title, or null when it isn't a tech role we track. */
export function classifyFamily(title: string): Family | null {
  if (NOT_TECH.test(title)) return null
  return FAMILY_RULES.find(([, re]) => re.test(title))?.[0] ?? null
}

const CITIES: [string, RegExp][] = [
  ['Bengaluru', /bengaluru|bangalore/i], ['Hyderabad', /hyderabad/i], ['Pune', /\bpune\b/i], ['Mumbai', /mumbai/i],
  ['Delhi NCR', /delhi|gurgaon|gurugram|noida|\bncr\b/i], ['Chennai', /chennai/i], ['Kolkata', /kolkata/i],
  ['Ahmedabad', /ahmedabad/i], ['Jaipur', /jaipur/i], ['Kochi', /kochi|cochin/i], ['Coimbatore', /coimbatore/i], ['Indore', /indore/i],
]
export function parseLocation(raw: string): { india: boolean; cities: string[]; remote: boolean } {
  const cities = CITIES.filter(([, re]) => re.test(raw)).map(([c]) => c)
  return { india: cities.length > 0 || /\bindia\b/i.test(raw), cities, remote: /remote|work from home|\bwfh\b/i.test(raw) }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', bull: '•', hellip: '…', middot: '·' }
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
const decode = (t: string) => t.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, h, n) => d ? codePoint(+d) : h ? codePoint(parseInt(h, 16)) : ENTITIES[n] ?? m)

/** HTML to plain text. Postings are stored and rendered as text only, so employer HTML never reaches the DOM. */
export function htmlToText(html: string): string {
  let t = /&lt;\/?\w/.test(html) && !/<\w/.test(html) ? decode(html) : html
  t = t.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>\s*(?:<p[^>]*>)?/gi, '\n- ').replace(/<br\s*\/?>|<\/(?:p|div|h\d|ul|ol|li|tr|section)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decode(t).replace(/[ \t\u00a0\u200b]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n-\s*\n+/g, '\n- ').replace(/\n{3,}/g, '\n\n').trim()
}
