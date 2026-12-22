import {
    ApiKeyResponseSchema,
    CollectionResponseSchema,
    CollectionsResponseSchema,
    ErrorResponseSchema,
    HealthResponseSchema,
    PartnerApplicationConfigResponseSchema,
    PaymentSchema,
    PaymentWebhookSchema,
    PayoutResponseSchema,
    PayoutsResponseSchema,
    ProviderWebhookResponseSchema,
    ValidationErrorResponseSchema,
} from '../../src/response-schemas'
import {
    givenChangedResponse,
    givenPaginatedResponseCases,
    givenRequiredResponseFields,
    givenResponseCases,
    givenResponseFields,
    givenResponseRecords,
    givenStrictResponseObjects,
    givenWrongResponseType,
} from './givenResponse'
import { paymentOperators, paymentStatuses, paymentTypes } from './payments/givenPayment'

describe.each(givenResponseCases())('$name', ({ schema, response }) => {
    it('preserves the complete JSON response', () => {
        expect(schema.parse(response)).toStrictEqual(response)
    })

    it.each([undefined, null, [], 'response', 1, false])('rejects invalid response type %p', (value) => {
        expect(schema.safeParse(value).success).toBe(false)
    })

    if (response.message === 'Ok') {
        it('rejects a changed success message', () => {
            expect(schema.safeParse({ ...response, message: 'OK' }).success).toBe(false)
        })
    }

    it.each(givenStrictResponseObjects(response))('rejects unknown fields in $name', ({ path }) => {
        expect(schema.safeParse(givenChangedResponse(response, [...path, 'unexpected'], true)).success).toBe(false)
    })

    it.each(givenRequiredResponseFields(response))('rejects missing required field $name', ({ path }) => {
        expect(schema.safeParse(givenChangedResponse(response, path, undefined)).success).toBe(false)
    })

    it.each(givenResponseFields(response))('rejects a changed type for $name', ({ path, value }) => {
        expect(schema.safeParse(givenChangedResponse(response, path, givenWrongResponseType(value))).success).toBe(
            false,
        )
    })

    for (const { name, path, value } of givenResponseFields(response)) {
        if (path[path.length - 1] !== 'createdAt' && path[path.length - 1] !== 'updatedAt') {
            continue
        }
        it.each([
            new Date(String(value)),
            '2026-12-20T00:00:00Z',
            '2026-12-20T00:00:00.00Z',
            '2026-12-20T00:00:00.0000Z',
            '2026-12-20T00:00:00.000+00:00',
            '2026-12-20T00:00:00.000Z\n',
            '2026-12-20T00:00:00.000Z\r\n',
            '2026-02-30T00:00:00.000Z',
            'invalid-date',
        ])(`rejects non-wire timestamp ${name}: %p`, (timestamp) => {
            expect(schema.safeParse(givenChangedResponse(response, path, timestamp)).success).toBe(false)
        })
    }
})

describe.each(givenPaginatedResponseCases())('$name pagination', ({ schema, response }) => {
    it('preserves the complete cursor', () => {
        const paginatedResponse = givenChangedResponse(response, ['data', 'cursor'], givenResponseRecords().cursor)

        expect(schema.parse(paginatedResponse)).toStrictEqual(paginatedResponse)
    })

    it.each(['', 'a'.repeat(513), null, 1, {}])('rejects invalid cursor %p', (cursor) => {
        expect(schema.safeParse(givenChangedResponse(response, ['data', 'cursor'], cursor)).success).toBe(false)
    })

    it('preserves an empty list without a cursor', () => {
        const data = response.data as Record<string, unknown>
        const emptyResponse = givenChangedResponse(response, ['data', Object.keys(data)[0]], [])

        expect(schema.parse(emptyResponse)).toStrictEqual(emptyResponse)
    })
})

describe('API key response format', () => {
    it.each(['0', 'a', 'f'])('preserves a lowercase hexadecimal key containing %s', (character) => {
        const response = { message: 'Ok', data: { apiKey: `slide_sk_${character.repeat(64)}` } }

        expect(ApiKeyResponseSchema.parse(response)).toStrictEqual(response)
    })

    it.each([
        '',
        'a'.repeat(64),
        `slide_sk_${'a'.repeat(63)}`,
        `slide_sk_${'a'.repeat(65)}`,
        `slide_sk_${'A'.repeat(64)}`,
        `slide_sk_${'g'.repeat(64)}`,
        `slide_pk_${'a'.repeat(64)}`,
        `slide_sk_${'a'.repeat(64)}\n`,
        `slide_sk_${'a'.repeat(64)}\r\n`,
    ])('rejects invalid key %p', (apiKey) => {
        expect(ApiKeyResponseSchema.safeParse({ message: 'Ok', data: { apiKey } }).success).toBe(false)
    })
})

describe('PartnerApplicationConfigResponseSchema balances and webhooks', () => {
    it.each(['collateral', 'reservedCollateral'])('validates the complete %s money string', (field) => {
        for (const value of ['0', '1', '90071992547409911234567890']) {
            const config = { ...givenResponseRecords().configuration, [field]: value }
            const response = { message: 'Ok', data: { config } }

            expect(PartnerApplicationConfigResponseSchema.parse(response)).toStrictEqual(response)
        }
    })

    it.each(['collateral', 'reservedCollateral'])('rejects invalid %s money values', (field) => {
        for (const value of ['', '-1', '+1', '1.5', '1e3', ' 1', '1 ', '1\n', '1\r\n', '01', '00', 1, null]) {
            const config = { ...givenResponseRecords().configuration, [field]: value }

            expect(PartnerApplicationConfigResponseSchema.safeParse({ message: 'Ok', data: { config } }).success).toBe(
                false,
            )
        }
    })

    it('preserves unconfigured webhook values', () => {
        const config = {
            ...givenResponseRecords().configuration,
            collectionWebhookUrl: null,
            payoutWebhookUrl: null,
            webhookSecretConfigured: false,
        }
        const response = { message: 'Ok', data: { config } }

        expect(PartnerApplicationConfigResponseSchema.parse(response)).toStrictEqual(response)
    })

    it.each(['collectionWebhookUrl', 'payoutWebhookUrl'])('rejects invalid %s destinations', (field) => {
        for (const value of [
            '',
            'invalid',
            'http://partner.example.com',
            'https://user@partner.example.com',
            'https://partner.example.com/#fragment',
        ]) {
            const config = { ...givenResponseRecords().configuration, [field]: value }

            expect(PartnerApplicationConfigResponseSchema.safeParse({ message: 'Ok', data: { config } }).success).toBe(
                false,
            )
        }
    })
})

describe('PaymentSchema field values', () => {
    it.each(paymentTypes)('preserves every %s status and operator', (type) => {
        for (const status of paymentStatuses) {
            for (const operator of paymentOperators) {
                const payment = { ...givenResponseRecords().payment, type, status, operator }

                expect(PaymentSchema.parse(payment)).toStrictEqual(payment)
            }
        }
    })

    it.each([1, Number.MAX_SAFE_INTEGER])('preserves safe positive integer amount %p', (amount) => {
        const payment = { ...givenResponseRecords().payment, amount }

        expect(PaymentSchema.parse(payment)).toStrictEqual(payment)
    })

    it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Infinity, NaN])('rejects invalid amount %p', (amount) => {
        expect(PaymentSchema.safeParse({ ...givenResponseRecords().payment, amount }).success).toBe(false)
    })

    it.each([null, 'provider-reference'])('preserves nullable provider reference %p', (providerReference) => {
        const payment = { ...givenResponseRecords().payment, providerReference }

        expect(PaymentSchema.parse(payment)).toStrictEqual(payment)
    })

    it.each([
        { type: 'transfer' },
        { status: 'complete' },
        { operator: 'unknown' },
        { currency: 'USD' },
        { reference: '' },
        { reference: 'a'.repeat(101) },
        { phoneNumber: '260971234567' },
        { phoneNumber: '+260971234567\n' },
        { phoneNumber: '+260971234567\r\n' },
        { providerReference: '' },
        { providerReference: 'a'.repeat(201) },
        { id: 'invalid' },
        { partnerId: 'invalid' },
        { applicationId: 'invalid' },
    ])('rejects invalid payment field values %j', (fields) => {
        expect(PaymentSchema.safeParse({ ...givenResponseRecords().payment, ...fields }).success).toBe(false)
    })
})

describe.each([
    { schema: CollectionResponseSchema, field: 'collection', type: 'payout' },
    { schema: PayoutResponseSchema, field: 'payout', type: 'collection' },
    { schema: CollectionsResponseSchema, field: 'collections', type: 'payout' },
    { schema: PayoutsResponseSchema, field: 'payouts', type: 'collection' },
])('$field payment type', ({ schema, field, type }) => {
    it('rejects the opposite payment type', () => {
        const payment = { ...givenResponseRecords().payment, type }
        const value = field === 'collections' || field === 'payouts' ? [payment] : payment

        expect(schema.safeParse({ message: 'Ok', data: { [field]: value } }).success).toBe(false)
    })
})

describe('ErrorResponseSchema', () => {
    it('rejects an empty error message', () => {
        expect(ErrorResponseSchema.safeParse({ message: '' }).success).toBe(false)
    })
})

describe('Fixed response values', () => {
    it.each([
        { status: 'OK', service: 'partners' },
        { status: 'ok', service: 'payments' },
    ])('rejects changed health values %j', (response) => {
        expect(HealthResponseSchema.safeParse(response).success).toBe(false)
    })

    it('rejects an unacknowledged provider webhook', () => {
        expect(ProviderWebhookResponseSchema.safeParse({ message: 'Ok', data: { received: false } }).success).toBe(
            false,
        )
    })
})

describe('ValidationErrorResponseSchema', () => {
    it.each([{}, { _root: ['Invalid request'], 'data.name': ['Required', 'Invalid name'] }, { name: [] }])(
        'preserves validation error records %j',
        (validationErrors) => {
            const response = { message: 'Validation error', validationErrors }

            expect(ValidationErrorResponseSchema.parse(response)).toStrictEqual(response)
        },
    )

    it.each([{ name: [''] }, { name: 'Required' }, { name: [1] }, { name: null }, { name: { message: 'Required' } }])(
        'rejects invalid validation error records %j',
        (validationErrors) => {
            expect(
                ValidationErrorResponseSchema.safeParse({ message: 'Validation error', validationErrors }).success,
            ).toBe(false)
        },
    )

    it('rejects a changed validation error message', () => {
        expect(
            ValidationErrorResponseSchema.safeParse({ message: 'Invalid request', validationErrors: {} }).success,
        ).toBe(false)
    })
})

describe.each(paymentTypes)('%s payment webhooks', (type) => {
    it.each(['successful', 'failed'])('preserves the matching %s event', (status) => {
        const response = { type: `${type}.${status}`, payment: { ...givenResponseRecords().payment, type, status } }

        expect(PaymentWebhookSchema.parse(response)).toStrictEqual(response)
    })

    it.each(['successful', 'failed'])('rejects every mismatched %s event', (status) => {
        for (const paymentType of paymentTypes) {
            for (const paymentStatus of paymentStatuses) {
                if (paymentType === type && paymentStatus === status) {
                    continue
                }
                const payment = { ...givenResponseRecords().payment, type: paymentType, status: paymentStatus }

                expect(PaymentWebhookSchema.safeParse({ type: `${type}.${status}`, payment }).success).toBe(false)
            }
        }
    })

    it.each(['created', 'pending', 'unknown'])('rejects a nonterminal %s event', (status) => {
        const payment = { ...givenResponseRecords().payment, type, status }

        expect(PaymentWebhookSchema.safeParse({ type: `${type}.${status}`, payment }).success).toBe(false)
    })
})
