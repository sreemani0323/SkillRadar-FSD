import { Link } from 'react-router'
import { usePageTitle } from '../api'

export default function Privacy() {
  usePageTitle('Privacy')
  return (
    <article className="prose">
      <h1>Privacy</h1>
      <p className="lead">SkillRadar has no ads and no tracking, and shares nothing about you with employers.</p>
      <h2>Without an account</h2>
      <p>The skills you tap stay in your browser. Your résumé and any job description you paste are read on your device and never sent anywhere.</p>
      <h2>With an account, or as a guest</h2>
      <p>Saving a job or watching a search starts a guest account. We then store your skills, the jobs you track with your notes and their history, and your alerts. If you register we also store your name, your email and a scrambled form of your password that can’t be turned back into it.</p>
      <p>One cookie keeps you signed in. It’s used for nothing else.</p>
      <h2>Technical records</h2>
      <p>To stop password guessing, we count recent attempts by network address and clear the counts at the next daily import. If a page crashes, the error and the page’s address are logged so it can be fixed. The companies that host SkillRadar, Vercel and Neon, process this data to run it, and may keep their own short-term server logs.</p>
      <h2>Leaving</h2>
      <p>You can download or delete everything from <Link to="/account">your account</Link> at any time. Guest work is erased about 30 days after your last visit.</p>
      <h2>Where the jobs come from</h2>
      <p>Postings are read once a day from companies’ own public job boards. You always apply on the company’s site.</p>
    </article>
  )
}
