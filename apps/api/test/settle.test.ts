// Unit tests for settling up: plain functions, no database.
import { describe, expect, it } from 'vitest'
import { EXACT_LIMIT, greedy, settleUp, type Balance, type Transfer } from '../src/settle.ts'

const people = (cents: Record<string, number>): Balance[] =>
  Object.entries(cents).map(([id, c]) => ({ id, cents: c }))

/** Apply the payments and return what is left of each balance. */
function after(balances: Balance[], transfers: Transfer[]) {
  const left = Object.fromEntries(balances.map((b) => [b.id, b.cents]))
  for (const t of transfers) {
    left[t.from]! += t.cents // paying reduces what you owe
    left[t.to]! -= t.cents // being paid reduces what you're owed
  }
  return left
}

/** The most zero-sum groups, by trying every way to split the people (slow, obviously right). */
function bruteForceGroups(cents: number[]): number {
  if (cents.length === 0) return 0
  const [first, ...rest] = cents
  let best = 0
  for (let mask = 0; mask < 1 << rest.length; mask++) {
    const inGroup = rest.filter((_, i) => mask & (1 << i))
    if (first! + inGroup.reduce((a, b) => a + b, 0) !== 0) continue
    best = Math.max(best, 1 + bruteForceGroups(rest.filter((_, i) => !(mask & (1 << i)))))
  }
  return best
}

describe('settleUp', () => {
  it('needs nothing when everyone is even', () => {
    expect(settleUp(people({ a: 0, b: 0 }))).toEqual([])
    expect(settleUp([])).toEqual([])
  })

  it('pays one person back directly', () => {
    expect(settleUp(people({ aino: 1250, eero: -1250 }))).toEqual([{ from: 'eero', to: 'aino', cents: 1250 }])
  })

  it('finds groups that cancel out, which the simple greedy plan misses', () => {
    // a, b and e are owed €2, €2 and €3; c owes €3 and d owes €4.
    const balances = people({ a: 200, b: 200, c: -300, d: -400, e: 300 })
    expect(greedy(balances)).toHaveLength(4)
    const plan = settleUp(balances)
    // c pays e, and d pays a and b: 3 payments.
    expect(plan).toHaveLength(3)
    expect(plan).toContainEqual({ from: 'c', to: 'e', cents: 300 })
    expect(Object.values(after(balances, plan)).every((c) => c === 0)).toBe(true)
  })

  it('always settles everyone, with the fewest payments possible', () => {
    let seed = 42
    const random = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed % n
    }
    for (let round = 0; round < 300; round++) {
      const n = 2 + random(6)
      const cents = Array.from({ length: n - 1 }, () => (random(9) - 4) * 500)
      cents.push(-cents.reduce((a, b) => a + b, 0))
      const balances = cents.map((c, i) => ({ id: `p${i}`, cents: c }))

      const plan = settleUp(balances)
      expect(Object.values(after(balances, plan)).every((c) => c === 0)).toBe(true)
      expect(plan.every((t) => t.cents > 0 && t.from !== t.to)).toBe(true)
      const unsettled = cents.filter((c) => c !== 0)
      expect(plan.length).toBe(unsettled.length - bruteForceGroups(unsettled))
    }
  })

  it('falls back to at most k - 1 payments for very large groups', () => {
    const k = EXACT_LIMIT + 4
    const balances = Array.from({ length: k }, (_, i) => ({ id: `p${i}`, cents: i < k / 2 ? 100 * (i + 1) : 0 }))
    const owed = balances.reduce((sum, b) => sum + b.cents, 0)
    balances.forEach((b, i) => {
      if (i >= k / 2) b.cents = -owed / (k / 2)
    })
    const plan = settleUp(balances)
    expect(plan.length).toBeLessThanOrEqual(k - 1)
    expect(Object.values(after(balances, plan)).every((c) => c === 0)).toBe(true)
  })

  it('refuses balances that do not add up to zero', () => {
    expect(() => settleUp(people({ a: 100, b: -99 }))).toThrow(/add up to zero/)
  })

  it('gives the same plan for the same balances in any order', () => {
    const one = people({ a: 500, b: -200, c: -300 })
    expect(settleUp([...one].reverse())).toEqual(settleUp(one))
  })
})
