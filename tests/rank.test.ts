import { expect, it } from 'vitest'
import { TARGET } from '../shared/match'
import { byFit, type Fit, type OpenJob } from '../web/src/catalog'

const fit = (name: string, score: number | null, days: number, level: OpenJob['level'] = 'fresher'): Fit & { name: string } =>
  ({ name, score, strong: false, away: null, job: { level, minYears: null, postedAt: new Date(Date.now() - days * 86_400_000).toISOString() } as OpenJob })
const order = (...fits: ReturnType<typeof fit>[]) => fits.sort(byFit).map((f) => (f as typeof fits[number]).name)

it('puts every recent strong fit above every old one', () => {
  expect(order(fit('old perfect', 1, 91), fit('recent just strong', TARGET, 89))).toEqual(['recent just strong', 'old perfect'])
})
it('keeps an old strong fit above recent jobs that hardly match', () => {
  expect(order(fit('recent poor', 0.2, 1), fit('unjudged', null, 1), fit('old strong', 0.8, 200))).toEqual(['old strong', 'recent poor', 'unjudged'])
})
it('leads with the newer of two equal fits', () => {
  expect(order(fit('older', 0.81, 20), fit('newer', 0.79, 2))).toEqual(['newer', 'older'])
})
