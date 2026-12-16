// Unit tests for the rotation rules: plain functions, no database.
import { describe, expect, it } from 'vitest'
import { addDays, formatDay, isPlausibleToday, nextInRotation, parseDay, turnAfterChange } from '../src/chores.ts'

describe('nextInRotation', () => {
  it('moves to the next person and wraps round', () => {
    expect(nextInRotation(['a', 'b', 'c'], 'a')).toBe('b')
    expect(nextInRotation(['a', 'b', 'c'], 'c')).toBe('a')
    expect(nextInRotation(['a'], 'a')).toBe('a')
  })

  it('starts from the top if nobody (or an outsider) has the turn', () => {
    expect(nextInRotation(['a', 'b'], null)).toBe('a')
    expect(nextInRotation(['a', 'b'], 'x')).toBe('a')
    expect(nextInRotation([], null)).toBeNull()
  })
})

describe('turnAfterChange', () => {
  it('keeps the turn if that person is still in', () => {
    expect(turnAfterChange(['a', 'b', 'c'], ['c', 'b'], 'b')).toBe('b')
  })

  it('passes the turn to the next person still in, in the old order', () => {
    expect(turnAfterChange(['a', 'b', 'c', 'd'], ['a', 'd'], 'b')).toBe('d')
    expect(turnAfterChange(['a', 'b', 'c'], ['a', 'b'], 'c')).toBe('a') // wraps round
  })

  it('falls back to the first newcomer, or nobody', () => {
    expect(turnAfterChange(['a'], ['x', 'y'], 'a')).toBe('x')
    expect(turnAfterChange(['a'], [], 'a')).toBeNull()
    expect(turnAfterChange([], ['x'], null)).toBe('x')
  })
})

describe('calendar days', () => {
  it('adds days across a daylight-saving change without drifting', () => {
    // Finland moves its clocks on the last Sunday of March.
    expect(formatDay(addDays(parseDay('2026-03-28'), 1))).toBe('2026-03-29')
    expect(formatDay(addDays(parseDay('2026-03-28'), 7))).toBe('2026-04-04')
  })

  it("accepts only a date that is today somewhere on Earth", () => {
    const now = new Date('2026-12-16T23:30:00Z')
    expect(isPlausibleToday('2026-12-16', now)).toBe(true)
    expect(isPlausibleToday('2026-12-17', now)).toBe(true) // already tomorrow in Helsinki
    expect(isPlausibleToday('2026-12-15', now)).toBe(true)
    expect(isPlausibleToday('2026-12-18', now)).toBe(false)
    expect(isPlausibleToday('2026-11-16', now)).toBe(false)
  })
})
