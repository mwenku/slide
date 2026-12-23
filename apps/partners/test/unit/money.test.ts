import { kwachaToNgwee, moneyNumber, ngweeToKwacha } from '../../utils/money'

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

describe('kwachaToNgwee', () => {
    it.each([
        { amount: 0.01, expected: 1 },
        { amount: 0.29, expected: 29 },
        { amount: 1, expected: 100 },
        { amount: 1.5, expected: 150 },
        { amount: 2.55, expected: 255 },
        { amount: 10.5, expected: 1050 },
        { amount: Number.MAX_SAFE_INTEGER / 100, expected: Number.MAX_SAFE_INTEGER - 1 },
    ])('converts $amount kwacha to exactly $expected ngwee', ({ amount, expected }) => {
        expect(kwachaToNgwee(amount)).toBe(expected)
    })

    it.each([0, -0.01, 0.001, 1.005, 0.1 + 0.2, Number.MAX_SAFE_INTEGER / 100 + 1, NaN, Infinity, -Infinity])(
        'rejects invalid kwacha %p without rounding',
        (amount) => {
            expect(kwachaToNgwee(amount)).toBeUndefined()
        },
    )
})

describe('ngweeToKwacha', () => {
    it.each([
        { amount: 0, expected: 0 },
        { amount: 1, expected: 0.01 },
        { amount: 255, expected: 2.55 },
        { amount: 1050, expected: 10.5 },
        { amount: Number.MAX_SAFE_INTEGER - 1, expected: Number.MAX_SAFE_INTEGER / 100 },
    ])('converts $amount ngwee to exactly $expected kwacha', ({ amount, expected }) => {
        expect(ngweeToKwacha(amount)).toBe(expected)
    })

    it.each([-1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1])('rejects invalid ngwee %p', (amount) => {
        expect(() => ngweeToKwacha(amount)).toThrow(new Error('Money amount must be nonnegative safe integer ngwee'))
    })

    it('rejects ngwee that cannot be represented exactly as numeric kwacha', () => {
        expect(() => ngweeToKwacha(Number.MAX_SAFE_INTEGER)).toThrow(
            new Error('Money amount cannot be represented exactly'),
        )
    })
})
