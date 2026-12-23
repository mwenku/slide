import { ServiceUnavailableError } from '@slide/core'
import { toAirtelAmount } from '../../../src/clients/airtel/airtelMoney'

it.each([
    { amount: 1, expected: 0.01 },
    { amount: 29, expected: 0.29 },
    { amount: 100, expected: 1 },
    { amount: 125, expected: 1.25 },
    { amount: 1500, expected: 15 },
    { amount: 9007199254740900, expected: 90071992547409 },
])('converts $amount ngwee into exact JSON kwacha', ({ amount, expected }) => {
    expect(toAirtelAmount(amount)).toBe(expected)
    expect(JSON.stringify(toAirtelAmount(amount))).toBe(JSON.stringify(expected))
})

it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1])(
    'rejects unsafe Airtel amount %p',
    (amount) => {
        expect(() => toAirtelAmount(amount)).toThrow(new ServiceUnavailableError('airtel payment amount is invalid'))
    },
)
