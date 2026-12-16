import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  addExpenseSchema,
  CURRENCY,
  parseAmount,
  splitEvenly,
  type Costs,
  type Expense,
  type Payment,
  type Transfer,
} from '@kotona/shared'
import { api, ApiRequestError, errorMessage } from '../api.ts'
import { useAuth } from '../auth.tsx'
import { localDay, useLiveHousehold } from '../live.ts'
import { getSocket } from '../socket.ts'
import { useHousehold } from './HouseholdLayout.tsx'

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: CURRENCY })
const format = (cents: number) => money.format(cents / 100)
const shortDate = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

type Entry =
  | { kind: 'expense'; date: string; createdAt: string; expense: Expense }
  | { kind: 'payment'; date: string; createdAt: string; payment: Payment }

/** /households/:id/costs: balances, the settle-up plan, a form and the history. */
export function CostsPage() {
  const { household } = useHousehold()
  const householdId = household.id
  const { user } = useAuth()
  const [costs, setCosts] = useState<Costs>()
  const [recording, setRecording] = useState<string>()
  const latest = useRef(0)

  // Every change reloads everything, so two loads can overlap. Only the answer
  // to the newest request is used: an older one arriving late can't win.
  const load = useCallback(async () => {
    const request = ++latest.current
    const res = await api.costs(householdId)
    if (request === latest.current) setCosts(res)
  }, [householdId])
  const { online, error, setError } = useLiveHousehold(householdId, load)
  const reload = useCallback(() => load().catch((err) => setError(errorMessage(err))), [load, setError])

  useEffect(() => {
    const socket = getSocket()
    const onChanged = (hid: string) => {
      if (hid === householdId) reload()
    }
    socket.on('costs:changed', onChanged)
    return () => {
      socket.off('costs:changed', onChanged)
    }
  }, [householdId, reload])

  async function record(t: Transfer) {
    const who = (p: { id: string; name: string }) => (p.id === user?.id ? 'you' : p.name)
    if (!window.confirm(`Record that ${who(t.from)} paid ${who(t.to)} ${format(t.cents)}?`)) return
    const key = `${t.from.id}-${t.to.id}`
    setRecording(key)
    try {
      await api.addPayment(householdId, { fromId: t.from.id, toId: t.to.id, amountCents: t.cents, paidOn: localDay() })
      setError('')
      await reload()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setRecording(undefined)
    }
  }

  async function remove(entry: Entry) {
    const what = entry.kind === 'expense' ? `“${entry.expense.description}”` : 'this payment'
    if (!window.confirm(`Delete ${what}? Balances will change for everyone involved.`)) return
    try {
      if (entry.kind === 'expense') await api.removeExpense(householdId, entry.expense.id)
      else await api.removePayment(householdId, entry.payment.id)
      setError('')
      await reload()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const name = (p: { id: string; name: string }) => (p.id === user?.id ? 'You' : p.name)
  const entries: Entry[] = [
    ...(costs?.expenses ?? []).map((e): Entry => ({ kind: 'expense', date: e.spentOn, createdAt: e.createdAt, expense: e })),
    ...(costs?.payments ?? []).map((p): Entry => ({ kind: 'payment', date: p.paidOn, createdAt: p.createdAt, payment: p })),
  ].sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt))

  return (
    <>
      <section className="card" aria-labelledby="balances">
        <div className="title-row spread">
          <h2 id="balances">Balances</h2>
          {!online && (
            <span className="badge" role="status">
              Reconnecting…
            </span>
          )}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!costs && !error && <p className="loading">Loading…</p>}

        {costs && (
          <ul className="balances">
            {costs.balances.map((b) => (
              <li key={b.person.id}>
                <span className="balance-name">{name(b.person)}</span>
                <span className={`balance ${b.cents > 0 ? 'owed' : b.cents < 0 ? 'owes' : 'even'}`}>
                  {b.cents === 0
                    ? 'settled up'
                    : b.cents > 0
                      ? `${b.person.id === user?.id ? 'are' : 'is'} owed ${format(b.cents)}`
                      : `${b.person.id === user?.id ? 'owe' : 'owes'} ${format(-b.cents)}`}
                </span>
              </li>
            ))}
          </ul>
        )}

        {costs && costs.settleUp.length > 0 && (
          <>
            <h3>
              Settle up in {costs.settleUp.length} payment{costs.settleUp.length === 1 ? '' : 's'}
            </h3>
            <ul className="transfers">
              {costs.settleUp.map((t) => {
                const key = `${t.from.id}-${t.to.id}`
                return (
                  <li key={key}>
                    <span>
                      <strong>{name(t.from)}</strong> {t.from.id === user?.id ? 'pay' : 'pays'}{' '}
                      <strong>{t.to.id === user?.id ? 'you' : t.to.name}</strong>{' '}
                      <span className="amount">{format(t.cents)}</span>
                    </span>
                    <button className="small-button" onClick={() => record(t)} disabled={recording === key}>
                      {recording === key ? 'Saving…' : 'Mark as paid'}
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
        {costs && costs.settleUp.length === 0 && costs.expenses.length > 0 && (
          <p className="muted small">Everyone is even. Nothing to pay back.</p>
        )}
      </section>

      <ExpenseForm householdId={householdId} onAdded={reload} />

      <section className="card" aria-labelledby="history">
        <h2 id="history">History</h2>
        {costs && entries.length === 0 && (
          <p className="muted empty-list">No costs yet. Add the first thing someone paid for.</p>
        )}
        <ul className="history">
          {entries.map((entry) =>
            entry.kind === 'expense' ? (
              <ExpenseRow key={entry.expense.id} expense={entry.expense} me={user?.id} onRemove={() => remove(entry)} />
            ) : (
              <li key={entry.payment.id} className="payment">
                <div className="history-main">
                  <span>
                    {name(entry.payment.from)} paid {entry.payment.to.id === user?.id ? 'you' : entry.payment.to.name}
                  </span>
                  <span className="muted small">
                    {shortDate(entry.payment.paidOn)} · payment, recorded by {entry.payment.addedBy}
                  </span>
                </div>
                <span className="amount">{format(entry.payment.amountCents)}</span>
                <button className="icon-button" onClick={() => remove(entry)} aria-label="Delete this payment">
                  ×
                </button>
              </li>
            ),
          )}
        </ul>
      </section>
    </>
  )
}

function ExpenseRow({ expense, me, onRemove }: { expense: Expense; me?: string; onRemove: () => void }) {
  const mine = expense.shares.find((s) => s.person.id === me)
  const payer = expense.paidBy.id === me ? 'you' : expense.paidBy.name
  return (
    <li>
      <div className="history-main">
        <span className="history-title">{expense.description}</span>
        <span className="muted small">
          {shortDate(expense.spentOn)} · paid by {payer} · split {expense.shares.length} way
          {expense.shares.length === 1 ? '' : 's'}
          {mine && ` · your share ${format(mine.amountCents)}`}
        </span>
      </div>
      <span className="amount">{format(expense.amountCents)}</span>
      <button className="icon-button" onClick={onRemove} aria-label={`Delete ${expense.description}`}>
        ×
      </button>
    </li>
  )
}

/** Add an expense: what, how much, who paid, and who shares it (evenly). */
function ExpenseForm({ householdId, onAdded }: { householdId: string; onAdded: () => Promise<void> }) {
  const { household } = useHousehold()
  const { user } = useAuth()
  const members = household.members
  const [between, setBetween] = useState<string[]>(members.map((m) => m.id))
  const [amountText, setAmountText] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const cents = parseAmount(amountText)
  const shares = cents && between.length ? splitEvenly(cents, between.length) : []
  const each =
    shares.length === 0
      ? ''
      : shares[0] === shares.at(-1)
        ? `${format(shares[0]!)} each`
        : `${format(shares.at(-1)!)}–${format(shares[0]!)} each`

  function toggle(id: string) {
    // Keep household order, so the odd cents always go to the same people.
    setBetween((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : members.map((m) => m.id).filter((x) => x === id || ids.includes(x))))
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const parsed = addExpenseSchema.safeParse({
      description: data.get('description'),
      amountCents: cents,
      paidById: data.get('paidById'),
      splitBetween: between,
      spentOn: data.get('spentOn'),
    })
    if (!parsed.success || cents === null) {
      // Show every problem at once, with a clearer message for a mistyped amount.
      const fields: Record<string, string> = {}
      for (const issue of parsed.error?.issues ?? []) fields[String(issue.path[0])] ??= issue.message
      if (cents === null) {
        fields.amountCents = amountText.trim() ? 'Write the amount like 12.50' : 'Enter an amount'
      }
      setErrors(fields)
      return
    }
    setErrors({})
    setSaving(true)
    try {
      await api.addExpense(householdId, parsed.data)
      form.reset()
      setAmountText('')
      setBetween(members.map((m) => m.id))
      await onAdded()
    } catch (err) {
      setErrors(
        err instanceof ApiRequestError && Object.keys(err.fields).length ? err.fields : { form: errorMessage(err) },
      )
    } finally {
      setSaving(false)
    }
  }

  const fieldError = (name: string) =>
    errors[name] && <p className="field-error" id={`expense-${name}-error`}>{errors[name]}</p>
  const invalid = (name: string) =>
    errors[name] ? { 'aria-invalid': true, 'aria-describedby': `expense-${name}-error` } : {}

  return (
    <section className="card" aria-labelledby="add-expense">
      <h2 id="add-expense">Add an expense</h2>
      <form className="expense-form" onSubmit={submit} noValidate>
        {errors.form && <p className="form-error" role="alert">{errors.form}</p>}
        <div className="expense-row">
          <div className="field grow">
            <label htmlFor="expense-description">What for</label>
            <input id="expense-description" name="description" placeholder="e.g. Groceries" autoComplete="off" {...invalid('description')} />
            {fieldError('description')}
          </div>
          <div className="field">
            <label htmlFor="expense-amount">Amount ({CURRENCY})</label>
            <input
              id="expense-amount"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              autoComplete="off"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              {...invalid('amountCents')}
            />
            {fieldError('amountCents')}
          </div>
        </div>
        <div className="expense-row">
          <div className="field grow">
            <label htmlFor="expense-paid-by">Paid by</label>
            <select id="expense-paid-by" name="paidById" defaultValue={user?.id} {...invalid('paidById')}>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id === user?.id ? `${m.name} (you)` : m.name}
                </option>
              ))}
            </select>
            {fieldError('paidById')}
          </div>
          <div className="field">
            <label htmlFor="expense-date">Date</label>
            <input id="expense-date" name="spentOn" type="date" defaultValue={localDay()} {...invalid('spentOn')} />
            {fieldError('spentOn')}
          </div>
        </div>
        <fieldset className="field split-between">
          <legend>
            Split evenly between {each && <span className="muted small">({each})</span>}
          </legend>
          <div className="people-checks">
            {members.map((m) => (
              <label key={m.id} className="check">
                <input type="checkbox" checked={between.includes(m.id)} onChange={() => toggle(m.id)} />
                {m.id === user?.id ? 'You' : m.name}
              </label>
            ))}
          </div>
          {fieldError('splitBetween')}
        </fieldset>
        <button className="small-button accent" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Add expense'}
        </button>
      </form>
    </section>
  )
}
