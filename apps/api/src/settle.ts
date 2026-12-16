// Settling up: given everyone's balance, which payments clear all debts with
// as few transfers as possible?
//
// With k people who aren't settled, k - 1 payments always work (pay everything
// through one chain). You can do better only when a smaller group's balances
// add up to zero on their own: each group of m people needs just m - 1
// payments. So the fewest payments = k - (the most zero-sum groups the people
// can be split into). Finding that is NP-hard in general, but households are
// small, so we try every subset (bitmask dynamic programming, O(2^k * k)).

export type Balance = { id: string; cents: number } // positive: is owed money
export type Transfer = { from: string; to: string; cents: number }

/** Above this many unsettled people, use the quick greedy plan (at most k - 1 payments). */
export const EXACT_LIMIT = 16

export function settleUp(balances: Balance[]): Transfer[] {
  const total = balances.reduce((sum, b) => sum + b.cents, 0)
  if (total !== 0) throw new Error(`Balances must add up to zero, not ${total}`)

  // Biggest amounts first, then by id, so the same balances give the same plan.
  const people = balances
    .filter((b) => b.cents !== 0)
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents) || a.id.localeCompare(b.id))
  if (people.length === 0) return []
  if (people.length > EXACT_LIMIT) return greedy(people)
  return zeroSumGroups(people).flatMap(greedy)
}

/** Split people into the largest number of groups whose balances each add up to zero. */
export function zeroSumGroups(people: Balance[]): Balance[][] {
  const n = people.length
  const full = (1 << n) - 1
  const sum = new Float64Array(1 << n)
  const groups = new Uint8Array(1 << n) // most zero-sum groups that fit inside this subset

  for (let mask = 1; mask <= full; mask++) {
    const low = 31 - Math.clz32(mask & -mask) // index of the lowest set bit
    sum[mask] = sum[mask & (mask - 1)]! + people[low]!.cents
    let best = 0
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) best = Math.max(best, groups[mask ^ (1 << i)]!)
    }
    groups[mask] = best + (sum[mask] === 0 ? 1 : 0)
  }

  // Walk back from everyone, taking out one person at a time along a best
  // path. Read forwards, the running total hits zero at the end of each group.
  const order: number[] = []
  for (let mask = full; mask; ) {
    const want = groups[mask]! - (sum[mask] === 0 ? 1 : 0)
    let i = 0
    while (!(mask & (1 << i)) || groups[mask ^ (1 << i)] !== want) i++
    order.push(i)
    mask ^= 1 << i
  }
  order.reverse()

  const result: Balance[][] = []
  let current: Balance[] = []
  let running = 0
  for (const i of order) {
    current.push(people[i]!)
    running += people[i]!.cents
    if (running === 0) {
      result.push(current)
      current = []
    }
  }
  return result
}

/**
 * Pay off a group whose balances add up to zero: the person who owes most pays
 * the person owed most, as much as one of them needs, until everyone is even.
 * Each payment settles at least one person, so m people need at most m - 1.
 */
export function greedy(group: Balance[]): Transfer[] {
  const owed = group.filter((b) => b.cents > 0).map((b) => ({ ...b }))
  const owing = group.filter((b) => b.cents < 0).map((b) => ({ id: b.id, cents: -b.cents }))
  const byMost = (a: Balance, b: Balance) => b.cents - a.cents || a.id.localeCompare(b.id)
  const transfers: Transfer[] = []

  while (owed.length && owing.length) {
    owed.sort(byMost)
    owing.sort(byMost)
    const to = owed[0]!
    const from = owing[0]!
    const cents = Math.min(to.cents, from.cents)
    transfers.push({ from: from.id, to: to.id, cents })
    to.cents -= cents
    from.cents -= cents
    if (to.cents === 0) owed.shift()
    if (from.cents === 0) owing.shift()
  }
  return transfers
}
