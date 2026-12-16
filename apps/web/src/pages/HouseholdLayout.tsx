import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router'
import { householdNameSchema, type HouseholdDetail } from '@kotona/shared'
import { api, ApiRequestError, errorMessage } from '../api.ts'
import { TopBar } from '../components/TopBar.tsx'
import { getSocket } from '../socket.ts'

export type HouseholdContext = {
  household: HouseholdDetail
  reload: () => Promise<void>
}

/** For the tab pages inside a household. */
export const useHousehold = () => useOutletContext<HouseholdContext>()

/** /households/:id/*: the household's name and tabs, with the tab page below. */
export function HouseholdLayout() {
  const { householdId = '' } = useParams()
  const [household, setHousehold] = useState<HouseholdDetail>()
  const [gone, setGone] = useState<'not-found' | 'removed'>()
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)

  const reload = useCallback(async () => {
    try {
      setHousehold((await api.household(householdId)).household)
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 404) setGone('not-found')
      else setError(errorMessage(err))
    }
  }, [householdId])

  useEffect(() => {
    reload()
  }, [reload])

  // Someone removed us, or deleted the household, while we had it open.
  useEffect(() => {
    const socket = getSocket()
    const onGone = (id: string) => {
      if (id === householdId) setGone('removed')
    }
    socket.on('household:gone', onGone)
    return () => {
      socket.off('household:gone', onGone)
    }
  }, [householdId])

  async function rename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = householdNameSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message)
      return
    }
    setError('')
    try {
      await api.renameHousehold(householdId, parsed.data.name)
      setRenaming(false)
      await reload()
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (gone) {
    return (
      <>
        <TopBar />
        <main className="page">
          <div className="card">
            <h1>{gone === 'removed' ? "You're no longer in this household" : 'Household not found'}</h1>
            <p className="muted">
              {gone === 'removed'
                ? 'It was deleted, or an admin removed you.'
                : "It may have been deleted, or you're not a member."}
            </p>
            <Link to="/">Back to your households</Link>
          </div>
        </main>
      </>
    )
  }

  return (
    <>
      <TopBar />
      <main className="page">
        <Link to="/" className="back">← Your households</Link>
        {error && <p className="form-error" role="alert">{error}</p>}
        {!household && !error && <p className="loading">Loading…</p>}

        {household && (
          <>
            {renaming ? (
              <form className="inline-form" onSubmit={rename}>
                <label htmlFor="name" className="visually-hidden">Household name</label>
                <input id="name" name="name" defaultValue={household.name} autoFocus />
                <button className="small-button" type="submit">Save</button>
                <button className="link" type="button" onClick={() => setRenaming(false)}>
                  Cancel
                </button>
              </form>
            ) : (
              <div className="title-row">
                <h1>{household.name}</h1>
                {household.myRole === 'ADMIN' && (
                  <button className="link" onClick={() => setRenaming(true)}>Rename</button>
                )}
              </div>
            )}

            <nav className="tabs" aria-label="Household">
              <NavLink to="" end>Shopping</NavLink>
              <NavLink to="chores">Chores</NavLink>
              <NavLink to="costs">Costs</NavLink>
              <NavLink to="members">Members ({household.members.length})</NavLink>
            </nav>

            <Outlet context={{ household, reload } satisfies HouseholdContext} />
          </>
        )}
      </main>
    </>
  )
}
