import type { Board, Fetcher } from '../server/ingest/sources'

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
export interface FakeJob { id: number; title: string; content: string; location?: string; days?: number }
const gh = (j: FakeJob) => ({ id: j.id, title: j.title, absolute_url: `https://example.com/jobs/${j.id}`, content: j.content, location: { name: j.location ?? 'Bengaluru, India' }, offices: [], first_published: daysAgo(j.days ?? j.id), updated_at: daysAgo(0) })

export const BOARDS: Board[] = [
  { ats: 'greenhouse', token: 'acme', slug: 'acme', name: 'Acme' },
  { ats: 'lever', token: 'globex', slug: 'globex', name: 'Globex' },
  { ats: 'smartrecruiters', token: 'Initech', slug: 'initech', name: 'Initech' },
]
export const ACME: FakeJob[] = [
  { id: 1, title: 'Backend Engineer', content: '&lt;h3&gt;Requirements&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;1+ years of experience building services in Java, Python or Go&lt;/li&gt;&lt;li&gt;SQL and Docker&lt;/li&gt;&lt;/ul&gt;&lt;h3&gt;Nice to have&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Kubernetes&lt;/li&gt;&lt;/ul&gt;' },
  { id: 2, title: 'Frontend Developer', content: '<h3>What you need</h3><ul><li>2-3 years of experience with React and TypeScript</li><li>CSS</li></ul><img src=x onerror="window.__xss=1">' },
  { id: 3, title: 'Senior Data Engineer', content: '<h3>Requirements</h3><p>6+ years of experience with Python, SQL, Apache Spark and Airflow</p>', location: 'Hyderabad, India' },
  { id: 4, title: 'Software Engineer Intern', content: '<h3>Requirements</h3><p>Python, Git and SQL</p>', location: 'Remote - India' },
  { id: 5, title: 'Account Executive', content: '<p>Sell things. Python a plus.</p>' },
  { id: 6, title: 'Backend Engineer, Berlin', content: '<p>Java and SQL</p>', location: 'Berlin, Germany' },
]

/** Stands in for every external API. Mutate `acme` between runs to simulate a board changing. */
export function fakeInternet() {
  const state = { acme: [...ACME], down: new Set<string>(), detailCalls: 0 }
  const fetcher: Fetcher = async (url) => {
    for (const d of state.down) if (url.includes(d)) throw new Error('HTTP 503')
    if (url.includes('greenhouse')) return { jobs: state.acme.map(gh) }
    if (url.includes('lever')) return [{
      id: 'lv-1', text: 'SDE I', hostedUrl: 'https://example.com/lv-1', country: 'IN', createdAt: Date.now() - 3 * 86_400_000, workplaceType: 'remote', categories: { location: 'Pune', allLocations: ['Pune'] },
      description: '<div>Build payments.</div>', lists: [{ text: 'Requirements', content: '<li>Java, Spring Boot and MySQL</li>' }], additional: '',
    }]
    if (/smartrecruiters.*postings\?/.test(url)) return { totalFound: 2, content: [
      { id: 'sr-1', name: 'QA Engineer', releasedDate: daysAgo(2), location: { city: 'Chennai' }, experienceLevel: { id: 'entry_level' } },
      { id: 'sr-2', name: 'Sales Manager', releasedDate: daysAgo(2), location: { city: 'Chennai' } },
    ] }
    if (url.includes('smartrecruiters')) { state.detailCalls++; return { jobAd: { sections: { qualifications: { text: '<ul><li>Selenium and Java</li><li>Git</li></ul>' } } } } }
    if (url.includes('hn.algolia')) return { hits: [
      { objectID: '9', title: 'PostgreSQL 19 released', url: 'https://example.com/pg', points: 300, num_comments: 12, created_at: daysAgo(1) },
      { objectID: '10', title: 'A gardening story', url: 'https://example.com/garden', points: 300, num_comments: 12, created_at: daysAgo(1) },
      { objectID: '11', title: 'Python trick', url: 'javascript:alert(1)', points: 300, num_comments: 12, created_at: daysAgo(1) },
    ] }
    throw new Error(`Unexpected request: ${url}`)
  }
  return { state, fetcher }
}
