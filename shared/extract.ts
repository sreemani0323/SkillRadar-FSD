import { SKILLS, type Family, type Level, type Skill } from './taxonomy'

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
const PREFERRED = /^\W*ideally\b|\bnot (?:required|mandatory)\b|nice[- ]to[- ]have|good[- ]to[- ]have|great[- ]to[- ]have|preferred|bonus|brownie|(?:is|are|be|would be) (?:a |an )?(?:big |huge |strong |added |definite )?(?:plus|advantage)|\bplus(?:es)?\s*[:.)]?$/i
// "About you" heads the requirements, so only the company's own "About" sections are skipped.
const IGNORE = /^(?:about (?!you\b|(?:the|this) (?:role|job|position|team|opportunity)|.*\brole\b)|who (?:we are|are we)|our (?:story|mission|culture|values|benefits)|benefits|perks|what we offer|what you(?:['’]ll| will| can)? (?:get|expect from us)|why\b|join us|inclusion|our commitment|how we (?:work|hire)|(?:the )?interview|equal (?:opportunity|employment)|compensation|life at|diversity|privacy|disclaimer)/i
const REQUIRED = /requirement|qualification|must[- ]have|what (?:you|we)(?:['’]ll| will)? (?:need|bring|look|are looking|expect)|what we(?:['’]re| are) looking|who you are|you have|you should|skills|about you|experience/i
/** An aside about one item, "cloud (AWS preferred)", leaves the rest of the line required. A closing "(preferred)" doesn't. */
const ASIDE = /\([^()]*\b(?:preferred|preferably|plus|bonus)\b[^()]*\)(?!\W*$)|\([^()]*\w[^()]*\b(?:preferred|a plus|a bonus)\b[^()]*\)/gi
const DEGREE = /\b(?:bachelor|master|degree|ph\.? ?d|m\.? ?s\.?c?|b\.? ?tech|m\.? ?tech)\b/i
/** Hiring notices that mention technology without asking for it. */
const NOTICE = /automated (?:employment|decision)|equal opportunity|local law|recruit(?:ment|ing) (?:and hiring )?process/i
const DUTIES = /responsibilit|what you|the role|the job|your role|role overview|day[- ]to[- ]day|^(?:technical environment|(?:our |the )?tech(?:nology)? stack)/i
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

const CHOICE_BEFORE = /(?:\bsuch as|\blike|\be\.?g\.?,?|\bfor example|\bone (?:or more )?of|\bany of|\beither|\bat least (?:one|two))[^.;]{0,45}$/i
const CHOICE_AFTER = /^[\s,)]*(?:(?:or|and)\s+)?(?:any\b|(?:any\s+)?(?:similar|equivalent|other|another|comparable|etc)\b)/i
/** Whether two mentions belong to one list: only separators between them, or short items we don't track. */
function sameList(between: string): boolean {
  const gap = between.replace(/\(preferred\)/i, '')
  if (gap.length > 60 || /[()]/.test(gap)) return false // brackets open or close a list of their own
  const parts = gap.split(/,|\/|&|\bor\b|\band\b/i).map((p) => p.trim())
  // The last part leads into the next skill, so words there ("experience with") start something new.
  return parts.length > 1 && !parts.at(-1) && parts.every((p) => p.split(/\s+/).length <= 2)
}
const VENDORS = new Set(['aws', 'azure', 'gcp'])
/** What a skill can be swapped for. .NET sits with the languages: "Java, .NET or Python". */
const kind = (k: Skill) => k.slug === 'dotnet' ? 'language' : k.category
interface Hit { skill: Skill; start: number; end: number }

/**
 * Which skills in a sentence stand in for each other. Only skills in the same list can: in "SQL, and one of Java
 * or Go" the "or" says nothing about SQL.
 */
function choices(sentence: string, hits: Hit[]): Skill[][] {
  const runs: Hit[][] = []
  for (const hit of hits.toSorted((a, b) => a.start - b.start)) {
    const run = runs.at(-1), last = run?.at(-1)
    if (last && hit.start >= last.end && sameList(sentence.slice(last.end, hit.start))) run!.push(hit)
    else runs.push([hit])
  }
  const out: Skill[][] = []
  for (let run of runs) {
    // "SQL, Python or R" is SQL, and then a choice of language.
    if (run[0]!.skill.slug === 'sql' && run.length > 2 && !/\bor\b|\//i.test(sentence.slice(run[0]!.end, run[1]!.start))) run = run.slice(1)
    if (run.length < 2) continue
    const between = (list: Hit[]) => list.slice(1).map((h, i) => sentence.slice(list[i]!.end, h.start))
    const isOr = (g: string) => /\bor\b(?! (?:later|above|higher|newer|more|greater)\b)/i.test(g)
    // The item after the last "or" closes the choice: "Python or R, statistics" still asks for statistics.
    const last = between(run).findLastIndex(isOr)
    if (last >= 0 && !CHOICE_BEFORE.test(sentence.slice(0, run[0]!.start))) run = run.slice(0, last + 2)
    const gaps = between(run)
    const skills = run.map((h) => h.skill)
    if (gaps.some(isOr)) { out.push(skills); continue }
    if (CHOICE_BEFORE.test(sentence.slice(0, run[0]!.start)) || CHOICE_AFTER.test(sentence.slice(run.at(-1)!.end))) { out.push(...Map.groupBy(skills, kind).values()); continue }
    // "AWS/GCP" and "a cloud platform (AWS, Azure, GCP)" both mean any one of them, and so does "writing scripts
    // (Python, Go)". "HTML/CSS" means both.
    const bracketed = sentence[run[0]!.start - 1] === '('
    const vendors = skills.filter((k) => VENDORS.has(k.slug))
    if (vendors.length > 1 && (bracketed || gaps.some((g) => g.includes('/')))) out.push(vendors)
    else if (bracketed && skills.every((k) => k.category === 'language' && k.slug !== 'sql')) out.push(skills)
    else if (gaps.every((g) => g.trim() === '/') && skills.every((k) => k.category === skills[0]!.category && k.category !== 'frontend')) out.push(skills)
  }
  return out.filter((g) => new Set(g).size > 1)
}

/** How firmly a posting asks for a skill. Earlier beats later when it's mentioned more than once. */
const TIERS = ['required', 'preferred', 'mentioned'] as const
type Tier = (typeof TIERS)[number]

/**
 * Reads skills from a posting, separating must-haves, nice-to-haves and either/or lists.
 *
 * A posting's own requirements list is the authority. Skills that only turn up in the company pitch or the
 * duties are must-haves just when there is no such list, or it names just one skill.
 * A skill in the title is always a must-have: nobody fits "C# & Angular Developer" without C# or Angular.
 */
export function extractJobSkills(text: string, company = '', title = ''): JobSkill[] {
  const found = new Map<string, { tier: Tier; grp: number | null; titled?: true }>()
  let nextGroup = 1
  const offered: { slugs: string[]; tier: Tier }[] = []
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
      if (NOTICE.test(sentence)) continue
      const spans: Hit[] = []
      for (const { skill, re } of MATCHERS) {
        // MongoDB's own postings all say "MongoDB"; only believe it in a requirements section.
        if (own && skill.name.toLowerCase() === own && section === 'body') continue
        // "A degree in Statistics" is about the degree.
        if ((skill.slug === 'statistics' || skill.slug === 'ml') && DEGREE.test(sentence)) continue
        for (const m of sentence.matchAll(re)) spans.push({ skill, start: m.index, end: m.index + m[0].length })
      }
      if (!spans.length) continue
      const wish = PREFERRED.test(sentence.replace(ASIDE, ''))
      const lineTier: Tier = section === 'preferred' || wish ? 'preferred' : section === 'required' ? 'required' : 'mentioned'
      // "AWS required (Azure is a plus)": only what's inside the brackets is optional.
      const extras = [...sentence.matchAll(ASIDE)].filter((m) => /\b(?:plus|bonus)\b/i.test(m[0])).map((m) => [m.index, m.index + m[0].length] as const)
      const group = new Map<Skill, number>()
      for (const options of choices(sentence, spans)) {
        for (const k of options) group.set(k, nextGroup)
        offered.push({ slugs: options.map((k) => k.slug), tier: lineTier })
        nextGroup++
      }
      for (const skill of new Set(spans.map((s) => s.skill))) {
        const optional = spans.every((s) => s.skill !== skill || extras.some(([a, b]) => s.start >= a && s.end <= b))
        const tier: Tier = optional && lineTier === 'required' ? 'preferred' : lineTier
        const slug = skill.slug, grp = group.get(skill) ?? null, prev = found.get(slug)
        if (prev?.titled && tier === 'required') delete prev.titled // the requirements list asks for it as well
        // Within a tier, a standalone mention wins over an either/or one.
        if (!prev || TIERS.indexOf(tier) < TIERS.indexOf(prev.tier)) found.set(slug, { tier, grp })
        else if (tier === prev.tier && grp === null) prev.grp = null
      }
    }
  }
  // "Java or Go", and elsewhere "deep Java knowledge": Java settles the choice, so Go isn't needed any more.
  for (const { slugs, tier } of offered) {
    if (tier !== 'required' || !slugs.some((s) => found.get(s)!.tier === 'required' && found.get(s)!.grp === null)) continue
    for (const s of slugs) { const f = found.get(s)!; if (f.grp !== null && f.tier === 'required') f.tier = 'preferred' }
  }
  // A group reduced to one member is no longer a choice.
  const sizes = new Map<number, number>()
  for (const f of found.values()) if (f.grp !== null) sizes.set(f.grp, (sizes.get(f.grp) ?? 0) + 1)
  for (const f of found.values()) if (f.grp !== null && sizes.get(f.grp) === 1) f.grp = null
  const listed = new Set([...found].filter(([, f]) => f.tier === 'required' && !f.titled).map(([slug, f]) => f.grp ?? slug)).size
  return [...found].map(([slug, { tier, grp }]) => ({ slug, grp, required: tier === 'required' || (tier === 'mentioned' && listed < 2) }))
}

const YEARS = /(?<![\d.])(\d{1,2})(?:\.\d)?\s*(?:\+|plus|or more)?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*)?(?:years?|yrs?)\b(?! with an? (?:master|ph))/gi

/** Minimum and maximum years of experience asked for, or null when the posting doesn't say. */
export function extractYears(text: string, title = ''): { min: number; max: number | null } | null {
  const hits: { min: number; max: number | null; strong: boolean }[] = []
  for (const { line, section } of sections(text)) {
    if (section === 'ignore') continue
    for (const m of line.matchAll(YEARS)) {
      const min = Number(m[1]); const max = m[2] ? Number(m[2]) : null
      if (min > 20 || (max !== null && max < min)) continue
      const around = line.slice(Math.max(0, m.index - 60), m.index + m[0].length + 80)
      if (section !== 'required' && !/experience|exp\b|engineer|develop|build|work|background|hands-on|professional/i.test(around)) continue
      if (/\b(?:for|over|past|last|founded|history|within|in) (?:the )?(?:past |last |over )?$/i.test(line.slice(Math.max(0, m.index - 14), m.index)) && !/experience/i.test(around)) continue
      hits.push({ min, max, strong: section === 'required' })
    }
  }
  const pick = hits.find((h) => h.strong) ?? hits[0]
  if (pick) return { min: pick.min, max: pick.max }
  // Some postings only say it in the title: "Site Reliability Engineer (1 to 3 Years)".
  return title ? extractYears(`Experience: ${title}`) : null
}

/** Title words decide first, because "Senior Engineer, 3+ years" is still a senior role. */
export function classifyLevel(title: string, minYears: number | null, entry?: 'intern' | 'fresher'): Level | null {
  if (/\bintern(?:ship)?s?\b|\btrainee\b|\bapprentice/i.test(title)) return 'intern'
  if (/\b(?:senior|sr|(?<!technical )staff|principal|lead|manager|director|head|architect|vp|vice[- ]president|postdoc|distinguished|iii|iv|sde[- ]?[34]|l[5-9])\b/i.test(title)) return 'senior'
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
const NOT_TECH = /\b(?:sales|account (?:executive|manager)|marketing|recruit|talent|legal|counsel|finance|accountant|payroll|hr\b|human resources|people partner|partnerships?|business development|collections?|content writer|copywriter|civil|mechanic(?:al|s)?|electrical|hardware|analog|vlsi|asic|chip|circuit|nand|ip verification|gpu (?:core|fullchip)|power architecture|industrial engineer|physical design|design verification|digital design|layout|field service|fire safety|bioanalysis|pharma|manufacturing|warehouse associate|field officer|relationship manager|audit|tax|procurement|facilities|executive assistant|customer success manager|product (?:manager|management|marketing)|program manager|designer)\b/i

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
