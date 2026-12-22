import {
    AdminAuthorizationSchema,
    ApiKeySchema,
    CollectionParams,
    EmptyBodySchema,
    EmptyInputSchema,
    HttpHeadersSchema,
    PaymentHeadersSchema,
    PayoutParams,
    ProviderWebhookBodySchema,
    ProviderWebhookRawBodySchema,
} from '../../src/request-schemas'

const paymentId = '00000000-0000-4000-8000-000000000001'

describe('request schemas', () => {
    it.each([
        { schema: EmptyInputSchema, input: {} },
        { schema: EmptyBodySchema, input: undefined },
        { schema: EmptyBodySchema, input: {} },
        {
            schema: HttpHeadersSchema,
            input: { accept: 'application/json', 'x-forwarded-for': ['one', 'two'], absent: undefined },
        },
        { schema: PaymentHeadersSchema, input: { 'idempotency-key': 'payment-123', accept: 'application/json' } },
        { schema: ApiKeySchema, input: `slide_sk_${'a'.repeat(64)}` },
        { schema: AdminAuthorizationSchema, input: `Bearer ${'a'.repeat(32)}` },
        { schema: CollectionParams, input: { collectionId: paymentId } },
        { schema: PayoutParams, input: { payoutId: paymentId } },
        { schema: ProviderWebhookBodySchema, input: { provider: ['value', 1, null, true] } },
        { schema: ProviderWebhookRawBodySchema, input: Buffer.from('{}') },
    ])('preserves valid input $input', ({ schema, input }) => {
        expect(schema.parse(input)).toStrictEqual(input)
    })

    it.each([
        { schema: EmptyInputSchema, input: { unexpected: true } },
        { schema: EmptyBodySchema, input: null },
        { schema: EmptyBodySchema, input: { unexpected: true } },
        { schema: HttpHeadersSchema, input: { accept: 1 } },
        { schema: PaymentHeadersSchema, input: {} },
        { schema: PaymentHeadersSchema, input: { 'idempotency-key': ['payment-123'] } },
        { schema: PaymentHeadersSchema, input: { 'idempotency-key': 'short' } },
        { schema: ApiKeySchema, input: `slide_sk_${'A'.repeat(64)}` },
        { schema: ApiKeySchema, input: `slide_sk_${'a'.repeat(64)}\n` },
        { schema: AdminAuthorizationSchema, input: 'Basic token' },
        { schema: AdminAuthorizationSchema, input: 'Bearer token\n' },
        { schema: CollectionParams, input: { collectionId: 'invalid' } },
        { schema: CollectionParams, input: { collectionId: paymentId, unexpected: true } },
        { schema: PayoutParams, input: { payoutId: 'invalid' } },
        { schema: PayoutParams, input: { payoutId: paymentId, unexpected: true } },
        { schema: ProviderWebhookBodySchema, input: { provider: undefined } },
        { schema: ProviderWebhookRawBodySchema, input: '{}' },
    ])('rejects invalid input $input', ({ schema, input }) => {
        expect(schema.safeParse(input).success).toBe(false)
    })
})
