import { ProviderRequestSchema, ProviderResultSchema } from '@slide/core'
import type { ProviderRequest, ProviderResult } from '../../src/provider'
import { validateInput } from '../../src/utils/validateInput'
import { expectPaymentValidationError } from './payments/expectPaymentValidationError'
import {
    givenInvalidPaymentPhoneNumbers,
    givenPaymentInput,
    paymentCursor,
    paymentOperators,
} from './payments/givenPayment'

function givenProviderRequest(changes: Partial<ProviderRequest> = {}): ProviderRequest {
    return { paymentId: paymentCursor.id, ...givenPaymentInput(), ...changes }
}

function givenProviderResult(changes: Partial<ProviderResult> = {}): ProviderResult {
    return { reference: 'provider-reference', status: 'successful', ...changes }
}

function givenInvalidProviderAmounts() {
    return [
        { amount: '2500', errors: ['Invalid input: expected number, received string'] },
        { amount: 1.5, errors: ['Invalid input: expected int, received number'] },
        { amount: 1.005, errors: ['Invalid input: expected int, received number'] },
        { amount: 0.001, errors: ['Invalid input: expected int, received number'] },
        { amount: 0, errors: ['Too small: expected number to be >0'] },
        { amount: -1, errors: ['Too small: expected number to be >0'] },
        {
            amount: Number.MAX_SAFE_INTEGER + 1,
            errors: [
                `Too big: expected int to be <=${Number.MAX_SAFE_INTEGER}`,
                `Too big: expected number to be <=${Number.MAX_SAFE_INTEGER}`,
            ],
        },
    ]
}

describe('ProviderRequestSchema', () => {
    it.each(['+260000000000', '+260999999999'])('preserves exact phone number boundary %s', (phoneNumber) => {
        const request = givenProviderRequest({ phoneNumber })

        expect(validateInput(ProviderRequestSchema, request)).toStrictEqual(request)
    })

    describe.each(paymentOperators)('%s requests', (operator) => {
        it.each([1, Number.MAX_SAFE_INTEGER])('preserves the exact request with amount %i', (amount) => {
            const request = givenProviderRequest({ operator, amount })

            expect(validateInput(ProviderRequestSchema, request)).toStrictEqual(request)
        })
    })

    it.each(['A', 'A'.repeat(100)])('accepts reference boundary %p', (reference) => {
        const request = givenProviderRequest({ reference })

        expect(validateInput(ProviderRequestSchema, request)).toStrictEqual(request)
    })

    it('trims the request reference without changing the input', () => {
        const request = givenProviderRequest({ reference: ' Order 123 ' })

        expect(validateInput(ProviderRequestSchema, request)).toStrictEqual(givenProviderRequest())
        expect(request.reference).toBe(' Order 123 ')
    })

    it.each(givenInvalidProviderAmounts())('rejects invalid amount $amount', ({ amount, errors }) => {
        expectPaymentValidationError(
            () => validateInput(ProviderRequestSchema, { ...givenProviderRequest(), amount }),
            { amount: errors },
        )
    })

    it.each<{ input: object; errors: Record<string, string[]> }>([
        { input: { paymentId: 'invalid' }, errors: { paymentId: ['Invalid UUID'] } },
        { input: { currency: 'USD' }, errors: { currency: ['Invalid input: expected "ZMW"'] } },
        { input: { reference: '' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        { input: { reference: ' \t\n' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { reference: 'A'.repeat(101) },
            errors: { reference: ['Too big: expected string to have <=100 characters'] },
        },
        { input: { operator: 'unknown' }, errors: { operator: ['Invalid option: expected one of "airtel"|"mtn"'] } },
    ])('rejects malformed request fields %j', ({ input, errors }) => {
        expectPaymentValidationError(
            () => validateInput(ProviderRequestSchema, { ...givenProviderRequest(), ...input }),
            errors,
        )
    })

    it.each(givenInvalidPaymentPhoneNumbers())(
        'rejects invalid phone number $phoneNumber',
        ({ phoneNumber, errors }) => {
            expectPaymentValidationError(
                () => validateInput(ProviderRequestSchema, givenProviderRequest({ phoneNumber })),
                {
                    phoneNumber: errors,
                },
            )
        },
    )

    it.each(['\n', '\r', '\u2028', '\u2029'])('rejects a phone number ending with a line break %p', (lineBreak) => {
        expectPaymentValidationError(
            () =>
                validateInput(
                    ProviderRequestSchema,
                    givenProviderRequest({ phoneNumber: `+260971234567${lineBreak}` }),
                ),
            {
                phoneNumber: [
                    'Too big: expected string to have exactly 13 characters',
                    'Invalid string: must match pattern /^\\+260\\d{9}$/',
                ],
            },
        )
    })

    it.each([
        { field: 'paymentId', message: 'Invalid input: expected string, received undefined' },
        { field: 'amount', message: 'Invalid input: expected number, received undefined' },
        { field: 'currency', message: 'Invalid input: expected "ZMW"' },
        { field: 'reference', message: 'Invalid input: expected string, received undefined' },
        { field: 'phoneNumber', message: 'Invalid input: expected string, received undefined' },
        { field: 'operator', message: 'Invalid option: expected one of "airtel"|"mtn"' },
    ])('rejects a missing $field', ({ field, message }) => {
        const request: Record<string, unknown> = givenProviderRequest()
        delete request[field]

        expectPaymentValidationError(() => validateInput(ProviderRequestSchema, request), { [field]: [message] })
    })

    it.each([
        'id',
        'partnerId',
        'applicationId',
        'type',
        'status',
        'sandbox',
        'providerReference',
        'createdAt',
        'updatedAt',
        'idempotencyKey',
        'requestDigest',
        'collateralReserved',
        'collateralApplied',
    ])('rejects an unexpected %s field', (field) => {
        expectPaymentValidationError(
            () => validateInput(ProviderRequestSchema, { ...givenProviderRequest(), [field]: 'unexpected' }),
            {
                _root: [`Unrecognized key: "${field}"`],
            },
        )
    })
})

describe('ProviderResultSchema', () => {
    describe.each(['pending', 'successful', 'failed', 'unknown'] as const)('%s results', (status) => {
        it.each(['A', 'A'.repeat(200)])('preserves the exact result with reference boundary %p', (reference) => {
            const result = givenProviderResult({ reference, status })

            expect(validateInput(ProviderResultSchema, result)).toStrictEqual(result)
        })
    })

    it.each<{ input: object; errors: Record<string, string[]> }>([
        { input: { reference: '' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { reference: 'A'.repeat(201) },
            errors: { reference: ['Too big: expected string to have <=200 characters'] },
        },
        { input: { reference: 123 }, errors: { reference: ['Invalid input: expected string, received number'] } },
        { input: { reference: null }, errors: { reference: ['Invalid input: expected string, received null'] } },
        {
            input: { status: 'created' },
            errors: { status: ['Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"'] },
        },
        {
            input: { status: 'success' },
            errors: { status: ['Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"'] },
        },
    ])('rejects malformed result fields %j', ({ input, errors }) => {
        expectPaymentValidationError(
            () => validateInput(ProviderResultSchema, { ...givenProviderResult(), ...input }),
            errors,
        )
    })

    it.each([
        { field: 'reference', message: 'Invalid input: expected string, received undefined' },
        { field: 'status', message: 'Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"' },
    ])('rejects a missing $field', ({ field, message }) => {
        const result: Record<string, unknown> = givenProviderResult()
        delete result[field]

        expectPaymentValidationError(() => validateInput(ProviderResultSchema, result), { [field]: [message] })
    })

    it.each(['paymentId', 'amount', 'currency', 'operator', 'phoneNumber', 'metadata'])(
        'rejects an unexpected %s field before projection',
        (field) => {
            expectPaymentValidationError(
                () => validateInput(ProviderResultSchema, { ...givenProviderResult(), [field]: 'unexpected' }),
                {
                    _root: [`Unrecognized key: "${field}"`],
                },
            )
        },
    )
})
