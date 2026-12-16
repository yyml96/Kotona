// Unit tests for the money helpers in @kotona/shared (used by the form and the API).
import { describe, expect, it } from 'vitest'
import { parseAmount, splitEvenly } from '@kotona/shared'

describe('parseAmount', () => {
  it('reads euros written the usual ways, into cents', () => {
    expect(parseAmount('12')).toBe(1200)
    expect(parseAmount('12.5')).toBe(1250)
    expect(parseAmount('12,50')).toBe(1250) // Finnish decimal comma
    expect(parseAmount(' 1 200,05 € ')).toBe(120005)
    expect(parseAmount('0.07')).toBe(7)
  })

  it('never goes through floating point', () => {
    // 0.1 + 0.2 = 0.30000000000000004 in floats; 19.99 * 100 = 1998.9999999999998.
    expect(parseAmount('19.99')).toBe(1999)
    expect(parseAmount('1.15')).toBe(115)
  })

  it('refuses anything that is not an amount', () => {
    for (const text of ['', 'abc', '12.345', '-5', '1e3', '12.', '.5', '12,5,0']) {
      expect(parseAmount(text)).toBeNull()
    }
  })
})

describe('splitEvenly', () => {
  it('always adds up to the total, never differing by more than a cent', () => {
    expect(splitEvenly(1000, 3)).toEqual([334, 333, 333])
    expect(splitEvenly(1001, 4)).toEqual([251, 250, 250, 250])
    expect(splitEvenly(5, 7)).toEqual([1, 1, 1, 1, 1, 0, 0])
    for (let cents = 1; cents < 400; cents += 7) {
      for (let n = 1; n <= 9; n++) {
        const shares = splitEvenly(cents, n)
        expect(shares.reduce((a, b) => a + b, 0)).toBe(cents)
        expect(Math.max(...shares) - Math.min(...shares)).toBeLessThanOrEqual(1)
      }
    }
  })
})
