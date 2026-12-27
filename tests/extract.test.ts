import { describe, expect, it, test } from 'vitest'
import { classifyFamily, classifyLevel, extractJobSkills, extractYears, findSkills, htmlToText, parseLocation, parseSkillList, resolveSkill } from '../shared/extract'

const slugs = (t: string, company?: string) => extractJobSkills(t, company).map((s) => s.slug).sort()

describe('findSkills', () => {
  test.each([
    ['Own our go-to-market plan and go above and beyond', []],
    ['Experience in Java, Go or Rust', ['go', 'java', 'rust']],
    ['Golang services', ['go']],
    ['JavaScript only', ['javascript']],
    ['We react quickly and express ideas clearly', []],
    ['You excel at communication and rest well', []],
    ['R&D team, Series C funding', []],
    ['Python, R, SQL', ['python', 'r', 'sql']],
    ['Strong in C, C++ and Java', ['c', 'cpp', 'java']],
    ['Mobile apps in React Native', ['reactnative']],
    ['Deploy to k8s on AWS', ['aws', 'kubernetes']],
    ['Node.js, Next.js, and .NET.', ['dotnet', 'nextjs', 'nodejs']],
    ['We help customers be more agile, efficient and happy', []],
    ['A spark joy moment', []],
  ])('%s', (text, expected) => expect(findSkills(text).sort()).toEqual(expected))
})

describe('extractJobSkills', () => {
  it('separates must-haves from nice-to-haves by section', () => {
    const got = extractJobSkills('Requirements\n- Python and SQL\nNice to have\n- Docker')
    expect(got.find((s) => s.slug === 'python')?.required).toBe(true)
    expect(got.find((s) => s.slug === 'docker')?.required).toBe(false)
  })
  it('reads "is a plus" inside a sentence, without affecting the next sentence', () => {
    const got = extractJobSkills('- Docker is a plus. Java is essential.')
    expect(got.find((s) => s.slug === 'docker')?.required).toBe(false)
    expect(got.find((s) => s.slug === 'java')?.required).toBe(true)
  })
  it('groups either/or lists, and lets a standalone mention override the group', () => {
    const got = extractJobSkills('- One of Java, Python or Go\n- Deep Java knowledge')
    expect(got.find((s) => s.slug === 'java')?.grp).toBeNull()
    expect(got.find((s) => s.slug === 'python')?.grp).toBe(got.find((s) => s.slug === 'go')?.grp)
    expect(got.find((s) => s.slug === 'python')?.grp).not.toBeNull()
  })
  it('trusts the requirements list over the pitch and the duties', () => {
    const got = extractJobSkills("Customers embed our Flutter and React Native SDKs.\nWhat you'll do\n- Pick up backend work in Python\nMust-have\n- JavaScript and React\n- CSS\nNice-to-have\n- Flutter")
    expect(got.filter((s) => s.required).map((s) => s.slug).sort()).toEqual(['css', 'javascript', 'react'])
    expect(got.filter((s) => !s.required).map((s) => s.slug).sort()).toEqual(['flutter', 'python', 'reactnative'])
  })
  it('falls back to the whole posting when the requirements say too little', () => {
    const got = extractJobSkills('The role\n- Build services in Java with Kafka\nQualifications\n- Degree in computing, and some SQL')
    expect(got.every((s) => s.required)).toBe(true)
    expect(got.map((s) => s.slug).sort()).toEqual(['java', 'kafka', 'sql'])
  })
  it('separates sentences that a job board ran together', () => {
    const got = extractJobSkills('Qualifications\nBuild pages in Angular.Strong proficiency in C#.Experience with JavaScript and CSS.Familiarity with databases (e.g., MySQL, SQL Server).Good to have skills:Docker')
    const must = got.filter((s) => s.required && s.grp === null).map((s) => s.slug)
    expect(must).toEqual(expect.arrayContaining(['angular', 'csharp', 'javascript', 'css']))
    expect(got.find((s) => s.slug === 'docker')).toMatchObject({ required: false })
    expect(extractJobSkills('Requirements\n- Node.JS, ASP.NET and Vue.Js').map((s) => s.slug)).toEqual(expect.arrayContaining(['nodejs', 'dotnet', 'vue']))
  })
  it('makes a skill in the title a must-have, unless the title offers a choice', () => {
    const got = extractJobSkills('You will use tools such as Angular, HTML or CSS. Also Git, SQL', '', 'Full Stack with C# & Angular')
    for (const slug of ['csharp', 'angular']) expect(got.find((s) => s.slug === slug)).toEqual({ slug, required: true, grp: null })
    const either = extractJobSkills('', '', 'Backend Engineer (Java or Go)')
    expect(new Set(either.map((s) => s.grp)).size).toBe(1)
    expect(either[0]!.grp).not.toBeNull()
  })
  it('ignores company boilerplate', () => {
    expect(slugs('About us\nOur platform runs on Kafka and Redis.\nRequirements\n- Java')).toEqual(['java'])
    expect(slugs('MongoDB is a leader.\nRequirements\n- Java', 'MongoDB')).toEqual(['java'])
    expect(slugs('Requirements\n- MongoDB', 'MongoDB')).toEqual(['mongodb'])
  })
})

test.each([
  ['Requirements\n- 3+ years of experience', { min: 3, max: null }],
  ['Requirements\n- 2 - 4 years experience in Java', { min: 2, max: 4 }],
  ['Requirements\n- 0 to 1 yrs of experience', { min: 0, max: 1 }],
  ['Total experience 7+ years', { min: 7, max: null }],
  ['We have been around for 25 years.', null],
  ['No numbers here', null],
])('extractYears: %s', (text, expected) => expect(extractYears(text)).toEqual(expected))

test.each([
  ['Senior Software Engineer', 1, 'senior'], ['Software Engineer Intern', null, 'intern'], ['Software Engineer', 1, 'fresher'], ['Software Engineer', 2, 'junior'], ['Software Engineer', 3, 'mid'],
  ['Software Engineer', 5, 'mid'], ['Software Engineer', 8, 'senior'], ['Software Engineer', null, null], ['SDE I', null, 'fresher'], ['SDE II', null, 'junior'], ['Internal Tools Engineer', null, null],
] as const)('classifyLevel: %s, %s years', (title, years, expected) => expect(classifyLevel(title, years)).toBe(expected))

test.each([
  ['Machine Learning Engineer', 'ml'], ['Full Stack Developer', 'fullstack'], ['SDE 2', 'software'], ['Site Reliability Engineer', 'devops'], ['Android Developer', 'mobile'],
  ['Data Analyst', 'analytics'], ['Sales Engineer', null], ['Product Manager, AI', null], ['Mechanical Engineer', null], ['Talent Partner', null], ['ASIC Verification Engineer', null], ['Power Architecture Engineer', null],
])('classifyFamily: %s', (title, expected) => expect(classifyFamily(title)).toBe(expected))

test('parseLocation', () => {
  expect(parseLocation('Bangalore; Gurugram')).toEqual({ india: true, cities: ['Bengaluru', 'Delhi NCR'], remote: false })
  expect(parseLocation('Remote - India')).toEqual({ india: true, cities: [], remote: true })
  expect(parseLocation('Indianapolis, Indiana').india).toBe(false)
})
test('htmlToText strips markup, scripts and double encoding', () => {
  expect(htmlToText('&lt;p&gt;Hi &amp;amp; bye&lt;/p&gt;')).toBe('Hi & bye')
  expect(htmlToText('<script>alert(1)</script><ul><li>One</li><li><p>Two</p></li></ul>')).toBe('- One\n\n- Two')
  expect(htmlToText('&#99999999;ok')).toBe('ok')
})
test.each([
  ['Python, React, SQL', ['python', 'react', 'sql'], []],
  ['k8s; HTML,, css,\nand Git', ['kubernetes', 'html', 'css', 'git'], []],
  ['Java, SQL and Git', ['java', 'sql', 'git'], []],
  ['Python, python, Basket weaving', ['python'], ['Basket weaving']],
  [' , ', [], []],
])('parseSkillList reads %j', (text, slugs, unknown) => { expect(parseSkillList(text)).toEqual({ slugs, unknown }) })

test('resolveSkill accepts aliases in any case', () => { expect(resolveSkill('K8s')).toBe('kubernetes'); expect(resolveSkill('nonsense')).toBeUndefined() })

// One sentence for each kind of mistake found by comparing 120 real postings with their labels. See accuracy/.
describe('mistakes the accuracy check found', () => {
  const read = (line: string) => {
    const got = extractJobSkills(`Requirements\n- ${line}\n- Figma\n- Excel`).filter((s) => s.slug !== 'figma' && s.slug !== 'excel'), by = new Map<number, string[]>()
    for (const s of got) if (s.grp !== null) by.set(s.grp, [...(by.get(s.grp) ?? []), s.slug].sort())
    return { must: got.filter((s) => s.required).map((s) => s.slug).sort(), nice: got.filter((s) => !s.required).map((s) => s.slug).sort(), any: [...by.values()] }
  }
  test.each<[string, string[], string[], string[][]]>([
    ['SQL, and one of Java or Go', ['go', 'java', 'sql'], [], [['go', 'java']]],
    ['Strong SQL, Python or R, statistical modelling', ['python', 'r', 'sql', 'statistics'], [], [['python', 'r']]],
    ['Python and a cloud platform (AWS, Azure, GCP)', ['aws', 'azure', 'gcp', 'python'], [], [['aws', 'azure', 'gcp']]],
    ['HTML/CSS and Git', ['css', 'git', 'html'], [], []],
    ['Cloud platforms (AWS preferred, GCP acceptable)', ['aws', 'gcp'], [], [['aws', 'gcp']]],
    ['AWS experience required (Azure is a plus)', ['aws'], ['azure'], []],
    ['Docker (preferred)', [], ['docker'], []],
    ['Ideally some Tableau', [], ['tableau'], []],
    ['A language such as Go (Preferred), Java, or Rust', ['go', 'java', 'rust'], [], [['go', 'java', 'rust']]],
    ['PySpark and RESTful services', ['rest', 'spark'], [], []],
    ['Build pipelines in Azure DevOps', ['cicd'], [], []],
    ['Kernel, networking and OS fundamentals', ['networking', 'os'], [], []],
    ['Micro-service based architectures', ['microservices'], [], []],
    ['Knowledge of ranking algorithms', [], [], []],
    ['Managing iOS, Android and Windows devices', [], [], []],
    ["Bachelor's degree in Statistics or Machine Learning", [], [], []],
  ])('%s', (line, must, nice, any) => {
    const got = read(line)
    expect(got.must).toEqual(must)
    expect(got.nice).toEqual(nice)
    expect(got.any).toEqual(any)
  })
  test('"About you" is a requirements list; the company\'s own pitch isn\'t', () => {
    expect(slugs('About Acme\nWe love Kafka.\nAbout you\n- Java\n- SQL\nWhy Acme\nWe use Rust.')).toEqual(['java', 'sql'])
    expect(extractYears('About you\n- 4+ years running production systems')).toEqual({ min: 4, max: null })
  })
  test('years', () => {
    expect(extractYears('Requirements\n- 4 or more years of Java')?.min).toBe(4)
    expect(extractYears('Requirements\n- 7.5+ years of experience')?.min).toBe(7)
    expect(extractYears('Requirements\n- Java', 'Reliability Engineer (1 to 3 Years)')).toEqual({ min: 1, max: 3 })
  })
  test('odd input stays fast', () => {
    const start = performance.now()
    extractJobSkills(`Requirements\n${'Go, Python/ (C++ or '.repeat(3000)}`); extractJobSkills('('.repeat(60_000)); extractJobSkills(`windows ${'a '.repeat(30_000)}android iOS`)
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

test('a vice president of any kind is senior', () => {
  expect(classifyLevel('Core Java Developer - Assistant Vice President', null)).toBe('senior')
  expect(classifyLevel('Associate Vice President - Data Analytics', 1)).toBe('senior')
})
