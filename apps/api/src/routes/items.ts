// The household's shopping list. Any member can add, tick, edit and remove.
import { Router } from 'express'
import { addItemSchema, updateItemSchema, type ShoppingItem } from '@kotona/shared'
import { requireMember } from '../access.ts'
import { db } from '../db.ts'
import { HttpError } from '../http-error.ts'
import { householdRoom, realtime } from '../realtime.ts'

// mergeParams: see :householdId from the parent router.
export const itemsRouter = Router({ mergeParams: true })
itemsRouter.use(requireMember)

const withNames = {
  addedBy: { select: { name: true } },
  checkedBy: { select: { name: true } },
} as const

type Row = Awaited<ReturnType<typeof db.shoppingItem.findFirstOrThrow<{ include: typeof withNames }>>>

const toItem = (row: Row): ShoppingItem => ({
  id: row.id,
  name: row.name,
  quantity: row.quantity,
  checked: row.checkedAt !== null,
  addedBy: row.addedBy?.name ?? null,
  checkedBy: row.checkedBy?.name ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

itemsRouter.get('/', async (req, res) => {
  const rows = await db.shoppingItem.findMany({
    where: { householdId: req.membership!.householdId },
    include: withNames,
    orderBy: { createdAt: 'asc' },
  })
  res.json({ items: rows.map(toItem) })
})

itemsRouter.post('/', async (req, res) => {
  const input = addItemSchema.parse(req.body)
  const { householdId } = req.membership!
  const row = await db.shoppingItem.create({
    data: { householdId, name: input.name, quantity: input.quantity, addedById: req.user!.id },
    include: withNames,
  })
  const item = toItem(row)
  realtime(req)?.to(householdRoom(householdId)).emit('item:saved', householdId, item)
  res.status(201).json({ item })
})

/** Remove every ticked item ("I'm back from the shop"). */
itemsRouter.delete('/checked', async (req, res) => {
  const { householdId } = req.membership!
  const ticked = await db.shoppingItem.findMany({
    where: { householdId, checkedAt: { not: null } },
    select: { id: true },
  })
  const ids = ticked.map((t) => t.id)
  await db.shoppingItem.deleteMany({ where: { householdId, id: { in: ids } } })
  if (ids.length) realtime(req)?.to(householdRoom(householdId)).emit('items:cleared', householdId, ids)
  res.json({ removed: ids.length })
})

itemsRouter.patch('/:itemId', async (req, res) => {
  const input = updateItemSchema.parse(req.body)
  const { householdId } = req.membership!
  const itemId = String(req.params.itemId)

  // Scoped by household: an item id from another household is "not found".
  const existing = await db.shoppingItem.findFirst({ where: { id: itemId, householdId } })
  if (!existing) throw new HttpError(404, 'Item not found')

  const checkChange =
    input.checked === undefined || input.checked === (existing.checkedAt !== null)
      ? {}
      : input.checked
        ? { checkedAt: new Date(), checkedById: req.user!.id }
        : { checkedAt: null, checkedById: null }

  const row = await db.shoppingItem.update({
    where: { id: itemId },
    data: { name: input.name, quantity: input.quantity, ...checkChange },
    include: withNames,
  })
  const item = toItem(row)
  realtime(req)?.to(householdRoom(householdId)).emit('item:saved', householdId, item)
  res.json({ item })
})

itemsRouter.delete('/:itemId', async (req, res) => {
  const { householdId } = req.membership!
  const itemId = String(req.params.itemId)
  const { count } = await db.shoppingItem.deleteMany({ where: { id: itemId, householdId } })
  if (count === 0) throw new HttpError(404, 'Item not found')
  realtime(req)?.to(householdRoom(householdId)).emit('item:removed', householdId, itemId)
  res.status(204).end()
})
