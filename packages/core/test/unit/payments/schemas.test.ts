import { IdempotencyKey, PaymentParams, ProviderRequestSchema, TransactionParams } from '@slide/core'
import type { ZodType } from 'zod'
import { createPaymentSchema } from '../../../src'
import { validateInput } from '../../../src/utils/validateInput'
import { expectPaymentValidationError } from './expectPaymentValidationError'
import {
    givenInvalidPaymentAmounts,
    givenInvalidPaymentPhoneNumbers,
    givenPaymentInput,
    paymentCursor,
    paymentOperators,
} from './givenPayment'

const identifierSchemas: { field: string; schema: ZodType }[] = [
    { field: 'paymentId', schema: PaymentParams },
    { field: 'transactionId', schema: TransactionParams },
]
const invalidIdempotencyKey = 'Invalid string: must match pattern /^[A-Za-z0-9_-]{8,128}$/'
type InvalidFields = { input: object; errors: Record<string, string[]> }

describe.each(identifierSchemas)('$field parameters', ({ field, schema }) => {
    it('preserves the complete valid identifier', () => {
        const input = { [field]: paymentCursor.id }

        expect(validateInput(schema, input)).toStrictEqual(input)
    })

    it('rejects an invalid identifier', () => {
        expectPaymentValidationError(() => validateInput(schema, { [field]: 'invalid' }), { [field]: ['Invalid UUID'] })
    })

    it('rejects extra parameters', () => {
        expectPaymentValidationError(
            () => validateInput(schema, { [field]: paymentCursor.id, applicationId: paymentCursor.id }),
            { _root: ['Unrecognized key: "applicationId"'] },
        )
    })
})

describe('IdempotencyKey', () => {
    it.each(['a'.repeat(8), 'Z'.repeat(128), 'Order_12-3'])('preserves a valid key %p', (key) => {
        expect(validateInput(IdempotencyKey, key)).toBe(key)
    })

    it.each(['a'.repeat(7), 'a'.repeat(129), 'order 123', 'order.123', 'order_12☃'])(
        'rejects invalid key syntax %p',
        (key) => {
            expectPaymentValidationError(() => validateInput(IdempotencyKey, key), { _root: [invalidIdempotencyKey] })
        },
    )

    it('rejects a missing idempotency key', () => {
        expectPaymentValidationError(() => validateInput(IdempotencyKey, undefined), {
            _root: ['Invalid input: expected string, received undefined'],
        })
    })

    it.each(['\n', '\r', '\u2028', '\u2029'])('rejects an idempotency key ending with a line break %p', (lineBreak) => {
        expectPaymentValidationError(() => validateInput(IdempotencyKey, `payment-123${lineBreak}`), {
            _root: [invalidIdempotencyKey],
        })
    })
})

describe('createPaymentSchema', () => {
    it.each(['+260000000000', '+260999999999'])('preserves exact phone number boundary %s', (phoneNumber) => {
        const input = givenPaymentInput({ phoneNumber })

        expect(validateInput(createPaymentSchema, input)).toStrictEqual(input)
    })

    describe.each(paymentOperators)('%s instructions', (operator) => {
        it.each([0.01, 1, 1.5, 2.55, 10.5, Number.MAX_SAFE_INTEGER / 100])(
            'preserves numeric kwacha instructions for amount %p and trims the reference',
            (amount) => {
                const input = givenPaymentInput({ operator, amount, reference: ' Order 123 ' })

                expect(validateInput(createPaymentSchema, input)).toStrictEqual(givenPaymentInput({ operator, amount }))
                expect(input.reference).toBe(' Order 123 ')
            },
        )
    })

    it.each(['A', 'A'.repeat(100)])('accepts reference boundary %p', (reference) => {
        const input = givenPaymentInput({ reference })

        expect(validateInput(createPaymentSchema, input)).toStrictEqual(input)
    })

    it.each(givenInvalidPaymentAmounts())('rejects invalid amount $amount', ({ amount, errors }) => {
        expectPaymentValidationError(() => validateInput(createPaymentSchema, { ...givenPaymentInput(), amount }), {
            amount: errors,
        })
    })

    it.each<InvalidFields>([
        { input: { reference: '' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        { input: { reference: ' \t\n' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { reference: 'A'.repeat(101) },
            errors: { reference: ['Too big: expected string to have <=100 characters'] },
        },
        { input: { currency: 'USD' }, errors: { currency: ['Invalid input: expected "ZMW"'] } },
        { input: { operator: 'unknown' }, errors: { operator: ['Invalid option: expected one of "airtel"|"mtn"'] } },
    ])('rejects invalid instructions %j', ({ input, errors }) => {
        expectPaymentValidationError(
            () => validateInput(createPaymentSchema, { ...givenPaymentInput(), ...input }),
            errors,
        )
    })

    it.each(givenInvalidPaymentPhoneNumbers())(
        'rejects invalid phone number $phoneNumber',
        ({ phoneNumber, errors }) => {
            expectPaymentValidationError(() => validateInput(createPaymentSchema, givenPaymentInput({ phoneNumber })), {
                phoneNumber: errors,
            })
        },
    )

    it.each(['\n', '\r', '\u2028', '\u2029'])('rejects a phone number ending with a line break %p', (lineBreak) => {
        expectPaymentValidationError(
            () => validateInput(createPaymentSchema, givenPaymentInput({ phoneNumber: `+260971234567${lineBreak}` })),
            {
                phoneNumber: [
                    'Too big: expected string to have exactly 13 characters',
                    'Invalid string: must match pattern /^\\+260\\d{9}$/',
                ],
            },
        )
    })

    it.each([
        'partnerId',
        'applicationId',
        'status',
        'type',
        'sandbox',
        'providerReference',
        'idempotencyKey',
        'requestDigest',
        'collateral',
        'reservedCollateral',
        'feeAmount',
        'feeApplied',
    ])('rejects client supplied %s', (field) => {
        expectPaymentValidationError(
            () => validateInput(createPaymentSchema, { ...givenPaymentInput(), [field]: 'unexpected' }),
            { _root: [`Unrecognized key: "${field}"`] },
        )
    })
})

describe('ProviderRequestSchema internal amount', () => {
    it.each([1, 1500, Number.MAX_SAFE_INTEGER])('preserves integer ngwee amount %p', (amount) => {
        const input = { ...givenPaymentInput({ amount }), paymentId: paymentCursor.id }

        expect(validateInput(ProviderRequestSchema, input)).toStrictEqual(input)
    })

    it('rejects fractional internal ngwee', () => {
        const input = { ...givenPaymentInput({ amount: 1.5 }), paymentId: paymentCursor.id }

        expectPaymentValidationError(() => validateInput(ProviderRequestSchema, input), {
            amount: ['Invalid input: expected int, received number'],
        })
    })
})
