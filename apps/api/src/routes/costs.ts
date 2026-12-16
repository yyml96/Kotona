// Shared costs: expenses, payments between members, balances and a settle-up plan.
// Every change takes the household lock, the same one member changes take, so
// money can't be added for someone at the moment they leave.
import { Router } from 'express'
import {
  addExpenseSchema,
  addPaymentSchema,
  splitEvenly,
  type Costs,
  type Expense,
  type Payment,
} from '@kotona/shared'
import { requireMember, withHouseholdLock, type Tx } from '../access.ts'
import { balances, person } from '../costs.ts'
import { parseDay, formatDay } from '../chores.ts'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { householdRoom, realtime } from '../realtime.ts'
import { settleUp } from '../settle.ts'

export const costsRouter = Router({ mergeParams: true })
costsRouter.use(requireMember)

/** How much history the page shows; balances always count all of it. */
const HISTORY = 100

const expenseInclude = {
  paidBy: person,
  addedBy: person,
  shares: { include: { user: person } },
} as const
const paymentInclude = { from: person, to: person, addedBy: person } as const

type ExpenseRow = Awaited<ReturnType<typeof db.expense.findFirstOrThrow<{ include: typeof expenseInclude }>>>
type PaymentRow = Awaited<ReturnType<typeof db.payment.findFirstOrThrow<{ include: typeof paymentInclude }>>>

const toExpense = (row: ExpenseRow): Expense => ({
  id: row.id,
  description: row.description,
  amountCents: row.amountCents,
  paidBy: row.paidBy,
  // Biggest share first, then by name, so the odd cents are easy to see.
  shares: row.shares
    .map((s) => ({ person: s.user, amountCents: s.amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents || a.person.name.localeCompare(b.person.name)),
  spentOn: formatDay(row.spentOn),
  addedBy: row.addedBy.name,
  createdAt: row.createdAt.toISOString(),
})

const toPayment = (row: PaymentRow): Payment => ({
  id: row.id,
  from: row.from,
  to: row.to,
  amountCents: row.amountCents,
  paidOn: formatDay(row.paidOn),
  addedBy: row.addedBy.name,
  createdAt: row.createdAt.toISOString(),
})

/** 400 unless every id belongs to a current member. */
async function assertMembers(tx: Tx, householdId: string, ids: string[], field: string) {
  const unique = [...new Set(ids)]
  const count = await tx.membership.count({ where: { householdId, userId: { in: unique } } })
  if (count !== unique.length) {
    throw new HttpError(400, 'Check who is involved', { [field]: 'Pick members of this household' })
  }
}

/** 409 if anyone involved has left: deleting it would change the balance of someone who's gone. */
async function assertStillMembers(tx: Tx, householdId: string, people: { id: string; name: string }[]) {
  const members = await tx.membership.findMany({
    where: { householdId, userId: { in: people.map((p) => p.id) } },
    select: { userId: true },
  })
  const gone = people.find((p) => !members.some((m) => m.userId === p.id))
  if (gone) {
    throw new HttpError(409, `${gone.name} has left the household, so this can't be deleted any more`)
  }
}

const changed = (req: Parameters<typeof realtime>[0], householdId: string) =>
  realtime(req)?.to(householdRoom(householdId)).emit('costs:changed', householdId)

costsRouter.get('/', async (req, res) => {
  const { householdId } = req.membership!
  const [totals, members, expenses, payments] = await Promise.all([
    balances(db, householdId),
    db.membership.findMany({ where: { householdId }, include: { user: person }, orderBy: { joinedAt: 'asc' } }),
    db.expense.findMany({
      where: { householdId },
      include: expenseInclude,
      orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
      take: HISTORY,
    }),
    db.payment.findMany({
      where: { householdId },
      include: paymentInclude,
      orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
      take: HISTORY,
    }),
  ])

  // Everyone in the household, even at zero. Former members are always at
  // zero (they can't leave otherwise), so they drop out.
  const people = new Map(members.map((m) => [m.user.id, m.user]))
  const list = members.map((m) => ({ person: m.user, cents: totals.get(m.user.id) ?? 0 }))
  const plan = settleUp(list.map((b) => ({ id: b.person.id, cents: b.cents }))).map((t) => ({
    from: people.get(t.from)!,
    to: people.get(t.to)!,
    cents: t.cents,
  }))

  const costs: Costs = {
    balances: list,
    settleUp: plan,
    expenses: expenses.map(toExpense),
    payments: payments.map(toPayment),
  }
  res.json(costs)
})

costsRouter.post('/expenses', async (req, res) => {
  const input = addExpenseSchema.parse(req.body)
  const { householdId } = req.membership!

  const row = await withHouseholdLock(householdId, async (tx) => {
    await assertMembers(tx, householdId, [input.paidById], 'paidById')
    await assertMembers(tx, householdId, input.splitBetween, 'splitBetween')
    const shares = splitEvenly(input.amountCents, input.splitBetween.length)
    return tx.expense.create({
      data: {
        householdId,
        description: input.description,
        amountCents: input.amountCents,
        paidById: input.paidById,
        spentOn: parseDay(input.spentOn),
        addedById: req.user!.id,
        shares: {
          create: input.splitBetween.map((userId, i) => ({ userId, amountCents: shares[i]! })),
        },
      },
      include: expenseInclude,
    })
  })
  changed(req, householdId)
  res.status(201).json({ expense: toExpense(row) })
})

costsRouter.delete('/expenses/:expenseId', async (req, res) => {
  const { householdId } = req.membership!
  await withHouseholdLock(householdId, async (tx) => {
    // Scoped by household: another household's expense is "not found".
    const expense = await tx.expense.findFirst({
      where: { id: String(req.params.expenseId), householdId },
      include: expenseInclude,
    })
    if (!expense) throw new HttpError(404, 'Expense not found')
    await assertStillMembers(tx, householdId, [expense.paidBy, ...expense.shares.map((s) => s.user)])
    await tx.expense.delete({ where: { id: expense.id } })
  })
  changed(req, householdId)
  res.status(204).end()
})

costsRouter.post('/payments', async (req, res) => {
  const input = addPaymentSchema.parse(req.body)
  const { householdId } = req.membership!

  const row = await withHouseholdLock(householdId, async (tx) => {
    await assertMembers(tx, householdId, [input.fromId], 'fromId')
    await assertMembers(tx, householdId, [input.toId], 'toId')
    return tx.payment.create({
      data: {
        householdId,
        fromId: input.fromId,
        toId: input.toId,
        amountCents: input.amountCents,
        paidOn: parseDay(input.paidOn),
        addedById: req.user!.id,
      },
      include: paymentInclude,
    })
  })
  changed(req, householdId)
  res.status(201).json({ payment: toPayment(row) })
})

costsRouter.delete('/payments/:paymentId', async (req, res) => {
  const { householdId } = req.membership!
  await withHouseholdLock(householdId, async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: String(req.params.paymentId), householdId },
      include: paymentInclude,
    })
    if (!payment) throw new HttpError(404, 'Payment not found')
    await assertStillMembers(tx, householdId, [payment.from, payment.to])
    await tx.payment.delete({ where: { id: payment.id } })
  })
  changed(req, householdId)
  res.status(204).end()
})
