import { moneyNumber } from '../../utils/money'

describe('moneyNumber', () => {
    it.each([
        { amount: 0n, expected: 0 },
        { amount: 1n, expected: 1 },
        { amount: 1050n, expected: 1050 },
        { amount: BigInt(Number.MAX_SAFE_INTEGER), expected: Number.MAX_SAFE_INTEGER },
    ])('returns $expected for $amount ngwee', ({ amount, expected }) => {
        expect(moneyNumber(amount)).toBe(expected)
    })

    it.each([-1n, BigInt(Number.MAX_SAFE_INTEGER) + 1n])('rejects invalid ngwee %p', (amount) => {
        expect(() => moneyNumber(amount)).toThrow(new Error('Money amount must be nonnegative safe integer ngwee'))
    })
})
