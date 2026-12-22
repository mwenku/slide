import type { ZodType } from 'zod'
import { createPaymentSchema } from '../../../src'
import { IdempotencyKey, PaymentParams, TransactionParams } from '../../../src/payment-schemas'
import { validateInput } from '../../../src/utils/validateInput'
import { expectPaymentValidationError } from './expectPaymentValidationError'
import { givenInvalidPaymentAmounts, givenPaymentInput, paymentCursor, paymentOperators } from './givenPayment'

const identifierSchemas: { field: string; schema: ZodType }[] = [
    { field: 'paymentId', schema: PaymentParams },
    { field: 'transactionId', schema: TransactionParams },
]
const invalidPhoneNumber = 'Invalid string: must match pattern /^\\+260\\d{9}$/'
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
    describe.each(paymentOperators)('%s instructions', (operator) => {
        it.each([1, Number.MAX_SAFE_INTEGER])(
            'preserves valid instructions for amount %i and trims the reference',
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

    it.each([
        '',
        '260971234567',
        '+26097123456',
        '+2609712345678',
        '+261971234567',
        '+26097123456a',
        ' +260971234567',
        '+260971234567 ',
    ])('rejects invalid phone number %p', (phoneNumber) => {
        expectPaymentValidationError(() => validateInput(createPaymentSchema, givenPaymentInput({ phoneNumber })), {
            phoneNumber: [invalidPhoneNumber],
        })
    })

    it.each(['\n', '\r', '\u2028', '\u2029'])('rejects a phone number ending with a line break %p', (lineBreak) => {
        expectPaymentValidationError(
            () => validateInput(createPaymentSchema, givenPaymentInput({ phoneNumber: `+260971234567${lineBreak}` })),
            { phoneNumber: [invalidPhoneNumber] },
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
    ])('rejects client supplied %s', (field) => {
        expectPaymentValidationError(
            () => validateInput(createPaymentSchema, { ...givenPaymentInput(), [field]: 'unexpected' }),
            { _root: [`Unrecognized key: "${field}"`] },
        )
    })
})
