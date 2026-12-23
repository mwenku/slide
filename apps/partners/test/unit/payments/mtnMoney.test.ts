import { ServiceUnavailableError } from '@slide/core'
import { fromMtnAmount, toMtnAmount } from '../../../src/clients/mtn/mtnMoney'

describe('MTN money conversion', () => {
    it.each([
        { minorUnits: 1, amount: '0.01' },
        { minorUnits: 10, amount: '0.10' },
        { minorUnits: 100, amount: '1.00' },
        { minorUnits: 125, amount: '1.25' },
        { minorUnits: 1000, amount: '10.00' },
        { minorUnits: 9007199254740991, amount: '90071992547409.91' },
    ])('converts $minorUnits ngwee exactly to and from $amount', ({ minorUnits, amount }) => {
        expect(toMtnAmount(minorUnits)).toBe(amount)
        expect(fromMtnAmount(amount)).toBe(minorUnits)
    })

    it.each([
        { amount: '1', minorUnits: 100 },
        { amount: '1.2', minorUnits: 120 },
        { amount: '90071992547409.9', minorUnits: 9007199254740990 },
    ])('accepts exact provider decimal $amount', ({ amount, minorUnits }) => {
        expect(fromMtnAmount(amount)).toBe(minorUnits)
    })

    it.each([0, -1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
        'rejects invalid minor-unit amount %s',
        (amount) => {
            expect(() => toMtnAmount(amount)).toThrow(new ServiceUnavailableError('mtn payment amount is invalid'))
        },
    )

    it.each([
        '',
        '0',
        '0.00',
        '-1',
        '1.234',
        '1.',
        '.1',
        '+1',
        '01.00',
        '1e2',
        ' 1',
        '1 ',
        '1\n',
        'NaN',
        'Infinity',
        '90071992547409.92',
        '90071992547410',
    ])('rejects malformed or unsafe provider amount %j', (amount) => {
        expect(() => fromMtnAmount(amount)).toThrow(new ServiceUnavailableError('mtn payment amount is invalid'))
    })
})
