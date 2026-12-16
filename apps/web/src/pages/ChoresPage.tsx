import { useEffect, useState, type FormEvent } from 'react'
import { createChoreSchema, type Chore, type Member, type Person } from '@kotona/shared'
import { api, ApiRequestError, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { localDay, useLiveHousehold } from '../live.ts'
import { getSocket } from '../socket.ts'
import { useHousehold } from './HouseholdLayout.tsx'

type Chores = Record<string, Chore>

/** Keep the newer copy: an older one can arrive late (HTTP answer vs. live event). */
function merge(chores: Chores, chore: Chore): Chores {
  const current = chores[chore.id]
  if (current && current.updatedAt > chore.updatedAt) return chores
  return { ...chores, [chore.id]: chore }
}

const DAY = 86_400_000
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY

/** "Every week", "Every 3 days"... */
function intervalLabel(days: number) {
  if (days === 1) return 'Every day'
  if (days === 7) return 'Every week'
  if (days % 7 === 0) return `Every ${days / 7} weeks`
  return `Every ${days} days`
}

/** How the due date reads from today, and whether it is late. */
function dueLabel(dueOn: string, today: string): { text: string; tone: 'late' | 'today' | 'later' } {
  const diff = dayNumber(dueOn) - dayNumber(today)
  if (diff < 0) return { text: `Overdue by ${-diff} day${diff === -1 ? '' : 's'}`, tone: 'late' }
  if (diff === 0) return { text: 'Due today', tone: 'today' }
  if (diff === 1) return { text: 'Due tomorrow', tone: 'later' }
  if (diff < 7) return { text: `Due in ${diff} days`, tone: 'later' }
  const date = new Date(`${dueOn}T00:00:00`)
  return { text: `Due ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, tone: 'later' }
}

function lastDoneLabel(lastDone: Chore['lastDone'], today: string) {
  if (!lastDone) return 'Not done yet'
  const ago = dayNumber(today) - dayNumber(lastDone.on)
  const when = ago <= 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`
  return `Last done ${when}${lastDone.by ? ` by ${lastDone.by}` : ''}`
}

/** /households/:id/chores: repeating chores that rotate between people, updated live. */
export function ChoresPage() {
  const { household } = useHousehold()
  const householdId = household.id
  const [chores, setChores] = useState<Chores>()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string>()
  const [busy, setBusy] = useState<string>()

  const load = async () => {
    const res = await api.chores(householdId)
    setChores(Object.fromEntries(res.chores.map((c) => [c.id, c])))
  }
  const { online, error, setError } = useLiveHousehold(householdId, load)

  useEffect(() => {
    const socket = getSocket()
    const onSaved = (hid: string, chore: Chore) => {
      if (hid === householdId) setChores((s) => s && merge(s, chore))
    }
    const onRemoved = (hid: string, choreId: string) => {
      if (hid !== householdId) return
      setChores((s) => {
        if (!s) return s
        const { [choreId]: _gone, ...rest } = s
        return rest
      })
    }
    socket.on('chore:saved', onSaved)
    socket.on('chore:removed', onRemoved)
    return () => {
      socket.off('chore:saved', onSaved)
      socket.off('chore:removed', onRemoved)
    }
  }, [householdId])

  // Not optimistic, unlike ticking a shopping item: the server decides who's
  // next and the new due date, and the client would have to copy those rules.
  async function complete(chore: Chore) {
    setBusy(chore.id)
    try {
      const res = await api.completeChore(householdId, chore.id, {
        turn: chore.turn,
        completedOn: localDay(),
      })
      setChores((s) => s && merge(s, res.chore))
      setError('')
    } catch (err) {
      setError(errorMessage(err))
      // Someone beat us to it: make sure we show their version.
      if (err instanceof ApiRequestError && err.status === 409) await load().catch(() => {})
    } finally {
      setBusy(undefined)
    }
  }

  async function remove(chore: Chore) {
    if (!window.confirm(`Delete “${chore.title}” and its history?`)) return
    try {
      await api.removeChore(householdId, chore.id)
      setChores((s) => {
        if (!s) return s
        const { [chore.id]: _gone, ...rest } = s
        return rest
      })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const today = localDay()
  const list = Object.values(chores ?? {}).sort(
    (a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title),
  )

  return (
    <section className="card" aria-labelledby="chores">
      <div className="title-row spread">
        <h2 id="chores">Chores</h2>
        {!online && (
          <span className="badge" role="status">
            Reconnecting…
          </span>
        )}
        {online && !adding && (
          <button className="small-button accent" onClick={() => setAdding(true)}>
            New chore
          </button>
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}

      {adding && (
        <ChoreForm
          members={household.members}
          onCancel={() => setAdding(false)}
          onSave={async (input) => {
            const res = await api.addChore(householdId, input)
            setChores((s) => s && merge(s, res.chore))
            setAdding(false)
          }}
        />
      )}

      {!chores && !error && <p className="loading">Loading…</p>}
      {chores && list.length === 0 && !adding && (
        <p className="muted empty-list">
          No chores yet. Add one, like taking out the bins, and choose who takes turns.
        </p>
      )}

      <ul className="chores">
        {list.map((chore) =>
          editing === chore.id ? (
            <li key={chore.id}>
              <ChoreForm
                chore={chore}
                members={household.members}
                onCancel={() => setEditing(undefined)}
                onSave={async (input) => {
                  const res = await api.updateChore(householdId, chore.id, input)
                  setChores((s) => s && merge(s, res.chore))
                  setEditing(undefined)
                }}
              />
            </li>
          ) : (
            <ChoreRow
              key={chore.id}
              chore={chore}
              today={today}
              busy={busy === chore.id}
              onComplete={complete}
              onEdit={() => setEditing(chore.id)}
              onRemove={remove}
            />
          ),
        )}
      </ul>
    </section>
  )
}

type RowProps = {
  chore: Chore
  today: string
  busy: boolean
  onComplete: (chore: Chore) => void
  onEdit: () => void
  onRemove: (chore: Chore) => void
}

function ChoreRow({ chore, today, busy, onComplete, onEdit, onRemove }: RowProps) {
  const { user } = useAuth()
  const due = dueLabel(chore.dueOn, today)
  const mine = chore.assignee?.id === user?.id
  const whose = !chore.assignee ? 'Nobody’s turn' : mine ? 'Your turn' : `${chore.assignee.name}’s turn`

  return (
    <li className={`chore ${due.tone}`}>
      <div className="chore-main">
        <div className="chore-head">
          <span className="chore-title">{chore.title}</span>
          <span className={`badge ${mine ? 'admin' : ''}`}>{whose}</span>
        </div>
        <p className="chore-meta small">
          <span className={`due ${due.tone}`}>{due.text}</span>
          <span className="muted"> · {intervalLabel(chore.intervalDays)}</span>
        </p>
        <ol className="rotation small" aria-label="Rotation order">
          {chore.rotation.map((p) => (
            <li key={p.id}>
              <span className={p.id === chore.assignee?.id ? 'current' : undefined}>{p.name}</span>
            </li>
          ))}
          {chore.rotation.length === 0 && <li className="muted">Nobody in the rotation. Edit to add people.</li>}
        </ol>
        <p className="muted small chore-last">{lastDoneLabel(chore.lastDone, today)}</p>
      </div>
      <div className="chore-actions">
        <button
          className={`small-button ${mine ? 'accent' : ''}`}
          onClick={() => onComplete(chore)}
          disabled={busy}
          title={!mine && chore.assignee ? `Do it for ${chore.assignee.name}` : undefined}
        >
          {busy ? 'Saving…' : 'Done'}
        </button>
        <div className="actions">
          <button className="link" onClick={onEdit}>Edit</button>
          <button className="link danger" onClick={() => onRemove(chore)}>Delete</button>
        </div>
      </div>
    </li>
  )
}

type FormProps = {
  chore?: Chore
  members: Member[]
  onSave: (input: {
    title: string
    intervalDays: number
    dueOn: string
    participantIds: string[]
  }) => Promise<void>
  onCancel: () => void
}

/** Add or edit a chore: name, how often, next due date and who takes turns, in order. */
function ChoreForm({ chore, members, onSave, onCancel }: FormProps) {
  const weekly = chore ? chore.intervalDays % 7 === 0 : true
  const [rotation, setRotation] = useState<Person[]>(
    chore ? chore.rotation : members.map(({ id, name }) => ({ id, name })),
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const prefix = chore ? `edit-${chore.id}` : 'new-chore'
  const outside = members.filter((m) => !rotation.some((p) => p.id === m.id))

  function move(index: number, by: -1 | 1) {
    const next = [...rotation]
    const [person] = next.splice(index, 1)
    next.splice(index + by, 0, person!)
    setRotation(next)
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const every = Number(data.get('every'))
    const parsed = createChoreSchema.safeParse({
      title: data.get('title'),
      intervalDays: data.get('unit') === 'weeks' ? every * 7 : every,
      dueOn: data.get('dueOn'),
      participantIds: rotation.map((p) => p.id),
    })
    if (!parsed.success) {
      const fields: Record<string, string> = {}
      for (const issue of parsed.error.issues) fields[String(issue.path[0])] ??= issue.message
      setErrors(fields)
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await onSave(parsed.data)
    } catch (err) {
      setErrors(err instanceof ApiRequestError && Object.keys(err.fields).length
        ? err.fields
        : { form: errorMessage(err) })
      setSaving(false)
    }
  }

  const fieldError = (name: string) =>
    errors[name] && <p className="field-error" id={`${prefix}-${name}-error`}>{errors[name]}</p>
  const invalid = (name: string) =>
    errors[name] ? { 'aria-invalid': true, 'aria-describedby': `${prefix}-${name}-error` } : {}

  return (
    <form className="chore-form" onSubmit={submit} noValidate>
      <h3>{chore ? `Edit “${chore.title}”` : 'New chore'}</h3>
      {errors.form && <p className="form-error" role="alert">{errors.form}</p>}

      <div className="field">
        <label htmlFor={`${prefix}-title`}>Chore</label>
        <input
          id={`${prefix}-title`}
          name="title"
          defaultValue={chore?.title}
          placeholder="e.g. Take out the bins"
          autoFocus
          {...invalid('title')}
        />
        {fieldError('title')}
      </div>

      <div className="chore-form-row">
        <div className="field">
          <label htmlFor={`${prefix}-every`}>Repeats every</label>
          <div className="every">
            <input
              id={`${prefix}-every`}
              name="every"
              type="number"
              min={1}
              inputMode="numeric"
              defaultValue={chore ? (weekly ? chore.intervalDays / 7 : chore.intervalDays) : 1}
              {...invalid('intervalDays')}
            />
            <label htmlFor={`${prefix}-unit`} className="visually-hidden">Unit</label>
            <select id={`${prefix}-unit`} name="unit" defaultValue={weekly ? 'weeks' : 'days'}>
              <option value="days">days</option>
              <option value="weeks">weeks</option>
            </select>
          </div>
          {fieldError('intervalDays')}
        </div>
        <div className="field">
          <label htmlFor={`${prefix}-due`}>{chore ? 'Next due' : 'First due'}</label>
          <input
            id={`${prefix}-due`}
            name="dueOn"
            type="date"
            defaultValue={chore?.dueOn ?? localDay()}
            {...invalid('dueOn')}
          />
          {fieldError('dueOn')}
        </div>
      </div>

      <fieldset className="field rotation-picker">
        <legend>Takes turns, in this order</legend>
        <ol>
          {rotation.map((p, i) => (
            <li key={p.id}>
              <span className="rotation-name">
                {p.name}
                {i === 0 && !chore && <span className="muted small"> starts</span>}
              </span>
              <button type="button" className="icon-button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${p.name} up`}>↑</button>
              <button type="button" className="icon-button" onClick={() => move(i, 1)} disabled={i === rotation.length - 1} aria-label={`Move ${p.name} down`}>↓</button>
              <button type="button" className="icon-button" onClick={() => setRotation(rotation.filter((x) => x.id !== p.id))} aria-label={`Take ${p.name} out`}>×</button>
            </li>
          ))}
        </ol>
        {outside.length > 0 && (
          <p className="add-people small">
            <span className="muted">Add: </span>
            {outside.map((m) => (
              <button
                type="button"
                key={m.id}
                className="chip"
                onClick={() => setRotation([...rotation, { id: m.id, name: m.name }])}
              >
                + {m.name}
              </button>
            ))}
          </p>
        )}
        {fieldError('participantIds')}
      </fieldset>

      <div className="actions">
        <button className="small-button accent" type="submit" disabled={saving}>
          {saving ? 'Saving…' : chore ? 'Save' : 'Add chore'}
        </button>
        <button className="link" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}
