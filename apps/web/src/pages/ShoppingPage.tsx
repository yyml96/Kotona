import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addItemSchema, type ShoppingItem } from '@kotona/shared'
import { api, errorMessage } from '../api.ts'
import { getSocket } from '../socket.ts'
import { useHousehold } from './HouseholdLayout.tsx'

type Items = Record<string, ShoppingItem>

/** Keep the newer copy: an older one can arrive late (HTTP answer vs. live event). */
function merge(items: Items, item: ShoppingItem): Items {
  const current = items[item.id]
  if (current && current.updatedAt > item.updatedAt) return items
  return { ...items, [item.id]: item }
}

function without(items: Items, ids: string[]): Items {
  const next = { ...items }
  for (const id of ids) delete next[id]
  return next
}

/** /households/:id: the shared shopping list, updated live. */
export function ShoppingPage() {
  const { household } = useHousehold()
  const householdId = household.id
  const [items, setItems] = useState<Items>()
  const [online, setOnline] = useState(true)
  const [error, setError] = useState('')
  const [nameError, setNameError] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const socket = getSocket()

    // Join the room first, then load the list: a change made in between
    // arrives as an event instead of being lost. Rooms don't survive a
    // reconnect, so this runs again every time the socket (re)connects.
    async function sync() {
      const joined = await socket.emitWithAck('household:join', householdId)
      if (!joined.ok) return setError(joined.error)
      try {
        const res = await api.items(householdId)
        setItems(Object.fromEntries(res.items.map((i) => [i.id, i])))
        setError('')
      } catch (err) {
        setError(errorMessage(err))
      }
    }

    const onConnect = () => {
      setOnline(true)
      sync()
    }
    const onDisconnect = () => setOnline(false)
    const onSaved = (hid: string, item: ShoppingItem) => {
      if (hid === householdId) setItems((s) => s && merge(s, item))
    }
    const onRemoved = (hid: string, itemId: string) => {
      if (hid === householdId) setItems((s) => s && without(s, [itemId]))
    }
    const onCleared = (hid: string, ids: string[]) => {
      if (hid === householdId) setItems((s) => s && without(s, ids))
    }

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('item:saved', onSaved)
    socket.on('item:removed', onRemoved)
    socket.on('items:cleared', onCleared)
    if (socket.connected) onConnect()
    else socket.connect()

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('item:saved', onSaved)
      socket.off('item:removed', onRemoved)
      socket.off('items:cleared', onCleared)
      socket.emit('household:leave', householdId)
    }
  }, [householdId])

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const parsed = addItemSchema.safeParse(Object.fromEntries(new FormData(form)))
    if (!parsed.success) {
      setNameError(parsed.error.issues[0]!.message)
      return
    }
    setNameError('')
    try {
      const res = await api.addItem(householdId, parsed.data)
      setItems((s) => s && merge(s, res.item))
      form.reset()
      nameInput.current?.focus() // ready for the next item
    } catch (err) {
      setNameError(errorMessage(err))
    }
  }

  /** Tick at once on screen ("optimistic"), and undo the tick if the server says no. */
  async function toggle(item: ShoppingItem) {
    const checked = !item.checked
    setItems((s) => s && { ...s, [item.id]: { ...item, checked } })
    try {
      const res = await api.updateItem(householdId, item.id, { checked })
      setItems((s) => s && merge(s, res.item))
    } catch (err) {
      setItems((s) => s && { ...s, [item.id]: item })
      setError(errorMessage(err))
    }
  }

  async function remove(item: ShoppingItem) {
    setItems((s) => s && without(s, [item.id]))
    try {
      await api.removeItem(householdId, item.id)
    } catch (err) {
      setItems((s) => s && merge(s, item))
      setError(errorMessage(err))
    }
  }

  async function clearChecked() {
    try {
      await api.clearChecked(householdId)
    } catch (err) {
      setError(errorMessage(err))
    }
    // The live event removes them from the list, for us and everyone else.
  }

  const all = Object.values(items ?? {}).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const toBuy = all.filter((i) => !i.checked)
  const inCart = all.filter((i) => i.checked)

  return (
    <section className="card" aria-labelledby="shopping">
      <div className="title-row spread">
        <h2 id="shopping">Shopping list</h2>
        {!online && (
          <span className="badge" role="status">
            Reconnecting…
          </span>
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      <form className="add-item" onSubmit={add} noValidate>
        <div className="add-name">
          <label htmlFor="item-name" className="visually-hidden">Item</label>
          <input
            id="item-name"
            name="name"
            ref={nameInput}
            placeholder="Add an item, e.g. oat milk"
            autoComplete="off"
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'item-name-error' : undefined}
          />
        </div>
        <label htmlFor="item-quantity" className="visually-hidden">How much (optional)</label>
        <input
          id="item-quantity"
          name="quantity"
          className="add-quantity"
          placeholder="How much"
          autoComplete="off"
        />
        <button className="small-button accent" type="submit">Add</button>
      </form>
      {nameError && <p className="field-error" id="item-name-error">{nameError}</p>}

      {!items && !error && <p className="loading">Loading…</p>}
      {items && all.length === 0 && (
        <p className="muted empty-list">The list is empty. Add the first thing you need.</p>
      )}

      {toBuy.length > 0 && (
        <ul className="items">
          {toBuy.map((item) => (
            <ItemRow key={item.id} item={item} onToggle={toggle} onRemove={remove} />
          ))}
        </ul>
      )}

      {inCart.length > 0 && (
        <>
          <div className="title-row spread">
            <h3>In the cart ({inCart.length})</h3>
            <button className="link" onClick={clearChecked}>Clear ticked items</button>
          </div>
          <ul className="items">
            {inCart.map((item) => (
              <ItemRow key={item.id} item={item} onToggle={toggle} onRemove={remove} />
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

type RowProps = {
  item: ShoppingItem
  onToggle: (item: ShoppingItem) => void
  onRemove: (item: ShoppingItem) => void
}

function ItemRow({ item, onToggle, onRemove }: RowProps) {
  const id = `item-${item.id}`
  const who = item.checked ? item.checkedBy : item.addedBy
  return (
    <li className={item.checked ? 'checked' : undefined}>
      <input id={id} type="checkbox" checked={item.checked} onChange={() => onToggle(item)} />
      <label htmlFor={id}>
        <span className="item-name">{item.name}</span>
        {item.quantity && <span className="item-quantity">{item.quantity}</span>}
        {who && (
          <span className="muted small item-who">
            {item.checked ? `got it: ${who}` : `added by ${who}`}
          </span>
        )}
      </label>
      <button className="icon-button" onClick={() => onRemove(item)} aria-label={`Remove ${item.name}`}>
        ×
      </button>
    </li>
  )
}
