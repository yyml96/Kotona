// Balances: what everyone has paid, owes and has paid back, in cents.
import type { Tx } from './access.ts'
import { db } from './db.ts'
import { HttpError } from './http-error.ts'

type Client = Tx | typeof db

/**
 * Each person's balance in this household: positive means they are owed money.
 *   paid for expenses - their shares + payments they made - payments they got
 * Summed in the database (GROUP BY), so it stays quick however long the history is.
 */
export async function balances(client: Client, householdId: string): Promise<Map<string, number>> {
  const [paid, shares, sent, got] = await Promise.all([
    client.expense.groupBy({ by: ['paidById'], where: { householdId }, _sum: { amountCents: true } }),
    client.expenseShare.groupBy({ by: ['userId'], where: { expense: { householdId } }, _sum: { amountCents: true } }),
    client.payment.groupBy({ by: ['fromId'], where: { householdId }, _sum: { amountCents: true } }),
    client.payment.groupBy({ by: ['toId'], where: { householdId }, _sum: { amountCents: true } }),
  ])
  const result = new Map<string, number>()
  const add = (id: string, cents: number | null) => result.set(id, (result.get(id) ?? 0) + (cents ?? 0))
  for (const row of paid) add(row.paidById, row._sum.amountCents)
  for (const row of shares) add(row.userId, -(row._sum.amountCents ?? 0))
  for (const row of sent) add(row.fromId, row._sum.amountCents)
  for (const row of got) add(row.toId, -(row._sum.amountCents ?? 0))
  return result
}

/** "€12.50", for messages from the API. */
export const euros = (cents: number) => `€${(Math.abs(cents) / 100).toFixed(2)}`

/** 409 unless `userId` is settled up. Runs inside the household lock, before someone leaves. */
export async function assertSettled(tx: Tx, householdId: string, userId: string, name: string, leaving: boolean) {
  const cents = (await balances(tx, householdId)).get(userId) ?? 0
  if (cents === 0) return
  const who = leaving ? 'You' : name
  const state = cents > 0 ? `${leaving ? 'are' : 'is'} owed ${euros(cents)}` : `${leaving ? 'owe' : 'owes'} ${euros(cents)}`
  throw new HttpError(409, `Settle up first: ${who} ${state}.`)
}

export const person = { select: { id: true, name: true } } as const
