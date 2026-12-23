import { ConflictError, ForbiddenError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { getCollection } from '../../../src/handlers/payments/getCollection'
import { getCollections } from '../../../src/handlers/payments/getCollections'
import { getPayout } from '../../../src/handlers/payments/getPayout'
import { getPayouts } from '../../../src/handlers/payments/getPayouts'
import { getApplicationTransaction } from '../../../src/handlers/payments/getTransaction'
import { getTransactions } from '../../../src/handlers/payments/getTransactions'
import { postCollection } from '../../../src/handlers/payments/postCollection'
import { postPayout } from '../../../src/handlers/payments/postPayout'
import { logger } from '../../../src/logger'
import {
    expectPaymentHttpError,
    expectPaymentHttpProviderCalls,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpContext,
    givenPaymentHttpCursor,
    givenPaymentHttpDigest,
    givenPaymentHttpInput,
    givenPaymentHttpInstructions,
    givenPaymentHttpProvider,
    givenPaymentHttpProviders,
    givenPaymentHttpRecord,
    givenPaymentHttpRepository,
    givenPaymentHttpResponse,
    givenPaymentHttpTransaction,
} from './givenPaymentHttp'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

const context = givenPaymentHttpContext()
const idempotencyKey = 'payment-key-123'
const paymentStatuses = ['created', 'pending', 'successful', 'failed', 'unknown'] as const
type InvalidInput = { input: unknown; errors: Record<string, string[]> }

describe.each([
    { name: 'postCollection', handler: postCollection, type: 'collection', field: 'collection' },
    { name: 'postPayout', handler: postPayout, type: 'payout', field: 'payout' },
] as const)('$name', ({ handler, type, field }) => {
    it.each([
        { operator: 'airtel', sandbox: true, amount: 15, ngwee: 1500, reference: 'order-123', key: idempotencyKey },
        { operator: 'mtn', sandbox: false, amount: 10.5, ngwee: 1050, reference: 'order-123', key: idempotencyKey },
        { operator: 'airtel', sandbox: false, amount: 0.01, ngwee: 1, reference: 'a', key: 'a'.repeat(8) },
        {
            operator: 'mtn',
            sandbox: true,
            amount: 2.55,
            ngwee: 255,
            reference: 'fractional-order',
            key: idempotencyKey,
        },
        {
            operator: 'mtn',
            sandbox: true,
            amount: Number.MAX_SAFE_INTEGER / 100,
            ngwee: Number.MAX_SAFE_INTEGER - 1,
            reference: 'a'.repeat(100),
            key: 'A_'.repeat(64),
        },
    ] as const)(
        'creates valid $operator instructions using the authenticated context and provider sandbox flag $sandbox',
        async ({ operator, sandbox, amount, ngwee, reference, key }) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            const provider = givenPaymentHttpProvider(sandbox)
            const input = givenPaymentHttpInput({ operator, amount, reference })
            const instructions = givenPaymentHttpInstructions(input, ngwee)
            const payment = givenPaymentHttpRecord({ ...instructions, type, sandbox })
            repository.findByIdempotency.mockResolvedValueOnce(null)
            providers.get.mockReturnValueOnce(provider)
            repository.create.mockResolvedValueOnce(payment)

            await expect(
                handler(context, { ...input, reference: ` ${reference} ` }, key, repository, providers),
            ).resolves.toStrictEqual({
                message: 'Ok',
                data: { [field]: givenPaymentHttpResponse(payment) },
            })
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, key]],
                create: [[context, type, instructions, key, givenPaymentHttpDigest(type, input, ngwee), sandbox]],
            })
            expect(repository.create.mock.calls[0][0]).toBe(context)
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [{ message: `Creating new ${type} submission`, ...context, type }],
            ])
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.log).mock.invocationCallOrder[0]).toBeLessThan(
                repository.create.mock.invocationCallOrder[0],
            )
            expect(providers.get.mock.calls).toStrictEqual([[operator, type]])
            expectPaymentHttpProviderCalls(provider)
        },
    )

    it.each<InvalidInput>([
        {
            input: { ...givenPaymentHttpInput(), amount: 0 },
            errors: {
                amount: [
                    'Too small: expected number to be >0',
                    'Amount must be representable as a positive whole number of ngwee',
                ],
            },
        },
        {
            input: { ...givenPaymentHttpInput(), amount: -1 },
            errors: {
                amount: [
                    'Too small: expected number to be >0',
                    'Amount must be representable as a positive whole number of ngwee',
                ],
            },
        },
        {
            input: { ...givenPaymentHttpInput(), amount: '1500' },
            errors: { amount: ['Invalid input: expected number, received string'] },
        },
        {
            input: { ...givenPaymentHttpInput(), amount: 1.005 },
            errors: { amount: ['Amount must be representable as a positive whole number of ngwee'] },
        },
        {
            input: { ...givenPaymentHttpInput(), amount: Number.MAX_SAFE_INTEGER / 100 + 1 },
            errors: {
                amount: [
                    `Too big: expected number to be <=${Number.MAX_SAFE_INTEGER / 100}`,
                    'Amount must be representable as a positive whole number of ngwee',
                ],
            },
        },
        {
            input: { ...givenPaymentHttpInput(), currency: 'USD' },
            errors: { currency: ['Invalid input: expected "ZMW"'] },
        },
        {
            input: { ...givenPaymentHttpInput(), reference: ' ' },
            errors: { reference: ['Too small: expected string to have >=1 characters'] },
        },
        {
            input: { ...givenPaymentHttpInput(), reference: 'a'.repeat(101) },
            errors: { reference: ['Too big: expected string to have <=100 characters'] },
        },
        {
            input: { ...givenPaymentHttpInput(), phoneNumber: '0977123456' },
            errors: {
                phoneNumber: [
                    'Too small: expected string to have exactly 13 characters',
                    'Invalid string: must match pattern /^\\+260\\d{9}$/',
                ],
            },
        },
        {
            input: { ...givenPaymentHttpInput(), operator: 'other' },
            errors: { operator: ['Invalid option: expected one of "airtel"|"mtn"'] },
        },
        {
            input: { ...givenPaymentHttpInput(), applicationId: context.applicationId },
            errors: { _root: ['Unrecognized key: "applicationId"'] },
        },
        {
            input: { ...givenPaymentHttpInput(), appId: context.applicationId },
            errors: { _root: ['Unrecognized key: "appId"'] },
        },
        {
            input: { ...givenPaymentHttpInput(), partnerId: context.partnerId },
            errors: { _root: ['Unrecognized key: "partnerId"'] },
        },
        { input: { ...givenPaymentHttpInput(), sandbox: true }, errors: { _root: ['Unrecognized key: "sandbox"'] } },
        { input: { ...givenPaymentHttpInput(), feeAmount: 100 }, errors: { _root: ['Unrecognized key: "feeAmount"'] } },
        {
            input: { ...givenPaymentHttpInput(), feeApplied: true },
            errors: { _root: ['Unrecognized key: "feeApplied"'] },
        },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid payment input %j before any dependency call', async ({ input, errors }) => {
        const repository = givenPaymentHttpRepository()
        const providers = givenPaymentHttpProviders()

        await expectPaymentHttpError(
            handler(context, input, idempotencyKey, repository, providers),
            new ValidationError(errors),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it.each(['\n', '\r', '\u2028', '\u2029'])(
        'rejects a phone number ending with line break %p before any dependency call',
        async (lineBreak) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            const input = givenPaymentHttpInput()

            await expectPaymentHttpError(
                handler(
                    context,
                    { ...input, phoneNumber: `${input.phoneNumber}${lineBreak}` },
                    idempotencyKey,
                    repository,
                    providers,
                ),
                new ValidationError({
                    phoneNumber: [
                        'Too big: expected string to have exactly 13 characters',
                        'Invalid string: must match pattern /^\\+260\\d{9}$/',
                    ],
                }),
            )

            expectPaymentHttpRepositoryCalls(repository)
            expect(providers.get.mock.calls).toStrictEqual([])
        },
    )

    it.each(['', 'a'.repeat(7), 'a'.repeat(129), ' payment-key-123', 'payment key 123', ['payment-key-123']])(
        'rejects an invalid idempotency key %p before lookup',
        async (key) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            const message = Array.isArray(key)
                ? 'Invalid input: expected string, received array'
                : 'Invalid string: must match pattern /^[A-Za-z0-9_-]{8,128}$/'

            await expectPaymentHttpError(
                handler(context, givenPaymentHttpInput(), key, repository, providers),
                new ValidationError({ _root: [message] }),
            )
            expectPaymentHttpRepositoryCalls(repository)
            expect(providers.get.mock.calls).toStrictEqual([])
        },
    )

    it('rejects an absent idempotency header before lookup', async () => {
        const repository = givenPaymentHttpRepository()
        const providers = givenPaymentHttpProviders()

        await expectPaymentHttpError(
            handler(context, givenPaymentHttpInput(), undefined, repository, providers),
            new ValidationError({
                _root: ['Invalid input: expected string, received undefined'],
            }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it.each(paymentStatuses)(
        'replays the complete %s payment without selecting a provider or writing',
        async (status) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            const payment = givenPaymentHttpRecord({
                type,
                status,
                providerReference: 'existing-provider-reference',
                updatedAt: new Date('2026-12-22T00:00:00.000Z'),
            })
            repository.findByIdempotency.mockResolvedValueOnce({ payment, requestDigest: givenPaymentHttpDigest(type) })

            await expect(
                handler(context, givenPaymentHttpInput(), idempotencyKey, repository, providers),
            ).resolves.toStrictEqual({ message: 'Ok', data: { [field]: givenPaymentHttpResponse(payment) } })
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([
                [
                    {
                        message: `Replaying existing ${type}`,
                        applicationId: context.applicationId,
                        paymentId: payment.id,
                        type,
                    },
                ],
            ])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, idempotencyKey]],
            })
            expect(providers.get.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { amount: 1501 },
        { reference: 'order-124' },
        { phoneNumber: '+260977123457' },
        { operator: 'mtn' },
    ] as const)(
        'rejects changed instructions %j for the same key without selecting a provider or writing',
        async (changes) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            repository.findByIdempotency.mockResolvedValueOnce({
                payment: givenPaymentHttpRecord({ type }),
                requestDigest: givenPaymentHttpDigest(type),
            })

            await expectPaymentHttpError(
                handler(context, givenPaymentHttpInput(changes), idempotencyKey, repository, providers),
                new ConflictError('Idempotency key is already used for different payment instructions'),
            )
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
                [
                    {
                        message: `${type === 'collection' ? 'Collection' : 'Payout'} rejected for idempotency conflict`,
                        applicationId: context.applicationId,
                        paymentId: givenPaymentHttpRecord().id,
                        type,
                    },
                ],
            ])
            expect(jest.mocked(logger.log).mock.calls).toStrictEqual([])
            expect(jest.mocked(logger.debug).mock.calls).toStrictEqual([])
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, idempotencyKey]],
            })
            expect(providers.get.mock.calls).toStrictEqual([])
        },
    )

    it('creates independent payments for the same key in different applications', async () => {
        const repository = givenPaymentHttpRepository()
        const providers = givenPaymentHttpProviders()
        const provider = givenPaymentHttpProvider()
        const input = givenPaymentHttpInput()
        const otherContext = givenPaymentHttpContext({ applicationId: '00000000-0000-4000-8000-000000000006' })
        const payment = givenPaymentHttpRecord({ type })
        const otherPayment = givenPaymentHttpRecord({
            ...otherContext,
            type,
            id: '00000000-0000-4000-8000-000000000005',
        })
        repository.findByIdempotency.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
        providers.get.mockReturnValueOnce(provider).mockReturnValueOnce(provider)
        repository.create.mockResolvedValueOnce(payment).mockResolvedValueOnce(otherPayment)

        await expect(handler(context, input, idempotencyKey, repository, providers)).resolves.toStrictEqual({
            message: 'Ok',
            data: { [field]: givenPaymentHttpResponse(payment) },
        })
        await expect(handler(otherContext, input, idempotencyKey, repository, providers)).resolves.toStrictEqual({
            message: 'Ok',
            data: { [field]: givenPaymentHttpResponse(otherPayment) },
        })
        expectPaymentHttpRepositoryCalls(repository, {
            findByIdempotency: [
                [context.applicationId, type, idempotencyKey],
                [otherContext.applicationId, type, idempotencyKey],
            ],
            create: [
                [
                    context,
                    type,
                    givenPaymentHttpInstructions(input),
                    idempotencyKey,
                    givenPaymentHttpDigest(type),
                    true,
                ],
                [
                    otherContext,
                    type,
                    givenPaymentHttpInstructions(input),
                    idempotencyKey,
                    givenPaymentHttpDigest(type),
                    true,
                ],
            ],
        })
        expect(providers.get.mock.calls).toStrictEqual([
            ['airtel', type],
            ['airtel', type],
        ])
        expectPaymentHttpProviderCalls(provider)
    })

    it('propagates an idempotency lookup error before provider selection', async () => {
        const repository = givenPaymentHttpRepository()
        const providers = givenPaymentHttpProviders()
        const error = new Error('Idempotency lookup failed')
        repository.findByIdempotency.mockRejectedValueOnce(error)

        await expect(handler(context, givenPaymentHttpInput(), idempotencyKey, repository, providers)).rejects.toBe(
            error,
        )
        expectPaymentHttpRepositoryCalls(repository, {
            findByIdempotency: [[context.applicationId, type, idempotencyKey]],
        })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('propagates provider selection failure without creating instructions or reserving through create', async () => {
        const repository = givenPaymentHttpRepository()
        const providers = givenPaymentHttpProviders()
        const error = new ServiceUnavailableError('airtel provider is not configured')
        repository.findByIdempotency.mockResolvedValueOnce(null)
        providers.get.mockImplementationOnce(() => {
            throw error
        })

        await expect(handler(context, givenPaymentHttpInput(), idempotencyKey, repository, providers)).rejects.toBe(
            error,
        )
        expectPaymentHttpRepositoryCalls(repository, {
            findByIdempotency: [[context.applicationId, type, idempotencyKey]],
        })
        expect(providers.get.mock.calls).toStrictEqual([['airtel', type]])
    })

    it.each([new ForbiddenError(), new ConflictError(), new Error('Payment creation failed')])(
        'propagates creation failure %p',
        async (error) => {
            const repository = givenPaymentHttpRepository()
            const providers = givenPaymentHttpProviders()
            const provider = givenPaymentHttpProvider()
            const input = givenPaymentHttpInput()
            repository.findByIdempotency.mockResolvedValueOnce(null)
            providers.get.mockReturnValueOnce(provider)
            repository.create.mockRejectedValueOnce(error)

            await expect(handler(context, input, idempotencyKey, repository, providers)).rejects.toBe(error)
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, idempotencyKey]],
                create: [
                    [
                        context,
                        type,
                        givenPaymentHttpInstructions(input),
                        idempotencyKey,
                        givenPaymentHttpDigest(type),
                        true,
                    ],
                ],
            })
            expect(providers.get.mock.calls).toStrictEqual([['airtel', type]])
            expectPaymentHttpProviderCalls(provider)
        },
    )
})

it('creates collection and payout instructions independently for the same application and key', async () => {
    const repository = givenPaymentHttpRepository()
    const providers = givenPaymentHttpProviders()
    const provider = givenPaymentHttpProvider()
    const input = givenPaymentHttpInput()
    const collection = givenPaymentHttpRecord()
    const payout = givenPaymentHttpRecord({ type: 'payout', id: '00000000-0000-4000-8000-000000000005' })
    repository.findByIdempotency.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    providers.get.mockReturnValueOnce(provider).mockReturnValueOnce(provider)
    repository.create.mockResolvedValueOnce(collection).mockResolvedValueOnce(payout)

    await expect(postCollection(context, input, idempotencyKey, repository, providers)).resolves.toStrictEqual({
        message: 'Ok',
        data: { collection: givenPaymentHttpResponse(collection) },
    })
    await expect(postPayout(context, input, idempotencyKey, repository, providers)).resolves.toStrictEqual({
        message: 'Ok',
        data: { payout: givenPaymentHttpResponse(payout) },
    })
    expectPaymentHttpRepositoryCalls(repository, {
        findByIdempotency: [
            [context.applicationId, 'collection', idempotencyKey],
            [context.applicationId, 'payout', idempotencyKey],
        ],
        create: [
            [
                context,
                'collection',
                givenPaymentHttpInstructions(input),
                idempotencyKey,
                givenPaymentHttpDigest('collection'),
                true,
            ],
            [
                context,
                'payout',
                givenPaymentHttpInstructions(input),
                idempotencyKey,
                givenPaymentHttpDigest('payout'),
                true,
            ],
        ],
    })
    expect(providers.get.mock.calls).toStrictEqual([
        ['airtel', 'collection'],
        ['airtel', 'payout'],
    ])
    expectPaymentHttpProviderCalls(provider)
})

describe.each([
    { name: 'getCollections', handler: getCollections, type: 'collection', field: 'collections' },
    { name: 'getPayouts', handler: getPayouts, type: 'payout', field: 'payouts' },
] as const)('$name', ({ handler, type, field }) => {
    it.each([
        { query: {}, limit: 20 },
        { query: { limit: '1' }, limit: 1 },
        { query: { limit: '100' }, limit: 100 },
    ])('validates list limits and scopes reads to the authenticated application %j', async ({ query, limit }) => {
        const repository = givenPaymentHttpRepository()
        const payment = givenPaymentHttpRecord({ type })
        repository.list.mockResolvedValueOnce([payment])

        await expect(handler(context, query, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { [field]: [givenPaymentHttpResponse(payment)] },
        })
        expectPaymentHttpRepositoryCalls(repository, { list: [[context.applicationId, type, limit + 1, undefined]] })
    })

    it('returns an empty list without a cursor', async () => {
        const repository = givenPaymentHttpRepository()
        repository.list.mockResolvedValueOnce([])

        await expect(handler(context, {}, repository)).resolves.toStrictEqual({ message: 'Ok', data: { [field]: [] } })
        expectPaymentHttpRepositoryCalls(repository, { list: [[context.applicationId, type, 21, undefined]] })
    })

    it.each(['2026-12-21T00:00:00.000Z', '2026-12-20T00:00:00.000Z'])(
        'continues from the last returned payment when the lookahead timestamp is %s',
        async (createdAt) => {
            const repository = givenPaymentHttpRepository()
            const firstPayment = givenPaymentHttpRecord({
                type,
                id: '00000000-0000-4000-8000-000000000005',
                createdAt: new Date('2026-12-22T00:00:00.000Z'),
            })
            const payment = givenPaymentHttpRecord({ type })
            const lookahead = givenPaymentHttpRecord({
                type,
                id: '00000000-0000-4000-8000-000000000001',
                createdAt: new Date(createdAt),
                status: 'unknown',
            })
            const cursor = givenPaymentHttpCursor(payment)
            repository.list.mockResolvedValueOnce([firstPayment, payment, lookahead]).mockResolvedValueOnce([lookahead])

            const firstPage = await handler(context, { limit: '2' }, repository)

            expect(firstPage).toStrictEqual({
                message: 'Ok',
                data: { [field]: [firstPayment, payment].map(givenPaymentHttpResponse), cursor: cursor.encodedCursor },
            })
            await expect(
                handler(context, { limit: '2', cursor: firstPage.data.cursor }, repository),
            ).resolves.toStrictEqual({
                message: 'Ok',
                data: { [field]: [givenPaymentHttpResponse(lookahead)] },
            })
            expectPaymentHttpRepositoryCalls(repository, {
                list: [
                    [context.applicationId, type, 3, undefined],
                    [context.applicationId, type, 3, cursor.cursor],
                ],
            })
        },
    )

    it.each<InvalidInput>([
        { input: { limit: '0' }, errors: { limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'] } },
        { input: { limit: '101' }, errors: { limit: ['Too big: expected number to be <=100'] } },
        { input: { limit: 1 }, errors: { limit: ['Invalid input: expected string, received number'] } },
        { input: { cursor: '' }, errors: { cursor: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { cursor: 'a'.repeat(513) },
            errors: { cursor: ['Too big: expected string to have <=512 characters'] },
        },
        { input: { cursor: 1 }, errors: { cursor: ['Invalid input: expected string, received number'] } },
        { input: { cursor: 'invalid' }, errors: { cursor: ['Invalid cursor'] } },
        { input: { cursor: '=' }, errors: { cursor: ['Invalid cursor'] } },
        {
            input: {
                cursor: Buffer.from(JSON.stringify({ ...givenPaymentHttpCursor().cursor, id: 'invalid' })).toString(
                    'base64url',
                ),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        {
            input: {
                cursor: Buffer.from(
                    JSON.stringify({ ...givenPaymentHttpCursor().cursor, createdAt: 'invalid' }),
                ).toString('base64url'),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        {
            input: {
                cursor: Buffer.from(
                    JSON.stringify({ ...givenPaymentHttpCursor().cursor, applicationId: context.applicationId }),
                ).toString('base64url'),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        { input: { applicationId: context.applicationId }, errors: { _root: ['Unrecognized key: "applicationId"'] } },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid list query %j before reading', async ({ input, errors }) => {
        const repository = givenPaymentHttpRepository()

        await expectPaymentHttpError(handler(context, input, repository), new ValidationError(errors))
        expectPaymentHttpRepositoryCalls(repository)
    })

    it('propagates a list failure', async () => {
        const repository = givenPaymentHttpRepository()
        const error = new Error('Payment listing failed')
        repository.list.mockRejectedValueOnce(error)

        await expect(handler(context, {}, repository)).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { list: [[context.applicationId, type, 21, undefined]] })
    })
})

describe.each([
    { name: 'getCollection', handler: getCollection, type: 'collection', field: 'collection' },
    { name: 'getPayout', handler: getPayout, type: 'payout', field: 'payout' },
] as const)('$name', ({ handler, type, field }) => {
    it.each(paymentStatuses)('returns the complete %s payment for the authenticated application', async (status) => {
        const repository = givenPaymentHttpRepository()
        const payment = givenPaymentHttpRecord({
            type,
            status,
            providerReference: 'provider-reference',
            feeAmount: 135,
            feeApplied: status === 'successful',
            updatedAt: new Date('2026-12-22T00:00:00.000Z'),
        })
        repository.get.mockResolvedValueOnce(payment)

        await expect(handler(context, payment.id, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { [field]: givenPaymentHttpResponse(payment) },
        })
        expectPaymentHttpRepositoryCalls(repository, { get: [[context.applicationId, type, payment.id]] })
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
    })

    it.each(['', 'invalid', `${givenPaymentHttpRecord().id} `])(
        'rejects invalid payment identifier %p before reading',
        async (paymentId) => {
            const repository = givenPaymentHttpRepository()

            await expectPaymentHttpError(
                handler(context, paymentId, repository),
                new ValidationError({ paymentId: ['Invalid UUID'] }),
            )
            expectPaymentHttpRepositoryCalls(repository)
        },
    )

    it('returns not found when the authenticated application cannot read that payment', async () => {
        const repository = givenPaymentHttpRepository()
        const payment = givenPaymentHttpRecord()
        const otherContext = givenPaymentHttpContext({ applicationId: '00000000-0000-4000-8000-000000000006' })
        repository.get.mockResolvedValueOnce(null)

        await expectPaymentHttpError(handler(otherContext, payment.id, repository), new NotFoundError())
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: `${type === 'collection' ? 'Collection' : 'Payout'} lookup rejected for missing or unowned payment`,
                    applicationId: otherContext.applicationId,
                    paymentId: payment.id,
                    type,
                },
            ],
        ])
        expectPaymentHttpRepositoryCalls(repository, { get: [[otherContext.applicationId, type, payment.id]] })
    })

    it('propagates the payment read error', async () => {
        const repository = givenPaymentHttpRepository()
        const payment = givenPaymentHttpRecord()
        const error = new Error('Payment read failed')
        repository.get.mockRejectedValueOnce(error)

        await expect(handler(context, payment.id, repository)).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { get: [[context.applicationId, type, payment.id]] })
    })
})

describe('getTransactions', () => {
    it.each([
        { query: {}, limit: 20 },
        { query: { limit: '1' }, limit: 1 },
        { query: { limit: '100' }, limit: 100 },
    ])('reads transactions for the authenticated application with validated limits %j', async ({ query, limit }) => {
        const repository = givenPaymentHttpRepository()
        const transaction = givenPaymentHttpTransaction()
        repository.listTransactions.mockResolvedValueOnce([transaction])

        await expect(getTransactions(context, query, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { transactions: [givenPaymentHttpResponse(transaction)] },
        })
        expectPaymentHttpRepositoryCalls(repository, {
            listTransactions: [[context.applicationId, limit + 1, undefined]],
        })
    })

    it('returns an empty transaction list without a cursor', async () => {
        const repository = givenPaymentHttpRepository()
        repository.listTransactions.mockResolvedValueOnce([])

        await expect(getTransactions(context, {}, repository)).resolves.toStrictEqual({
            message: 'Ok',
            data: { transactions: [] },
        })
        expectPaymentHttpRepositoryCalls(repository, { listTransactions: [[context.applicationId, 21, undefined]] })
    })

    it.each(['2026-12-21T00:00:00.000Z', '2026-12-20T00:00:00.000Z'])(
        'continues from the last returned transaction when the lookahead timestamp is %s',
        async (createdAt) => {
            const repository = givenPaymentHttpRepository()
            const firstTransaction = givenPaymentHttpTransaction({
                id: '00000000-0000-4000-8000-000000000005',
                createdAt: new Date('2026-12-22T00:00:00.000Z'),
            })
            const transaction = givenPaymentHttpTransaction()
            const lookahead = givenPaymentHttpTransaction({
                id: '00000000-0000-4000-8000-000000000001',
                createdAt: new Date(createdAt),
                type: 'payout',
                operator: 'mtn',
            })
            const cursor = givenPaymentHttpCursor(transaction)
            repository.listTransactions
                .mockResolvedValueOnce([firstTransaction, transaction, lookahead])
                .mockResolvedValueOnce([lookahead])

            const firstPage = await getTransactions(context, { limit: '2' }, repository)

            expect(firstPage).toStrictEqual({
                message: 'Ok',
                data: {
                    transactions: [firstTransaction, transaction].map(givenPaymentHttpResponse),
                    cursor: cursor.encodedCursor,
                },
            })
            await expect(
                getTransactions(context, { limit: '2', cursor: firstPage.data.cursor }, repository),
            ).resolves.toStrictEqual({
                message: 'Ok',
                data: { transactions: [givenPaymentHttpResponse(lookahead)] },
            })
            expectPaymentHttpRepositoryCalls(repository, {
                listTransactions: [
                    [context.applicationId, 3, undefined],
                    [context.applicationId, 3, cursor.cursor],
                ],
            })
        },
    )

    it.each<InvalidInput>([
        { input: { limit: '0' }, errors: { limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'] } },
        { input: { limit: '101' }, errors: { limit: ['Too big: expected number to be <=100'] } },
        { input: { limit: 1 }, errors: { limit: ['Invalid input: expected string, received number'] } },
        { input: { cursor: '' }, errors: { cursor: ['Too small: expected string to have >=1 characters'] } },
        {
            input: { cursor: 'a'.repeat(513) },
            errors: { cursor: ['Too big: expected string to have <=512 characters'] },
        },
        { input: { cursor: 1 }, errors: { cursor: ['Invalid input: expected string, received number'] } },
        { input: { cursor: 'invalid' }, errors: { cursor: ['Invalid cursor'] } },
        { input: { cursor: '=' }, errors: { cursor: ['Invalid cursor'] } },
        {
            input: {
                cursor: Buffer.from(JSON.stringify({ ...givenPaymentHttpCursor().cursor, id: 'invalid' })).toString(
                    'base64url',
                ),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        {
            input: {
                cursor: Buffer.from(
                    JSON.stringify({ ...givenPaymentHttpCursor().cursor, createdAt: 'invalid' }),
                ).toString('base64url'),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        {
            input: {
                cursor: Buffer.from(
                    JSON.stringify({ ...givenPaymentHttpCursor().cursor, applicationId: context.applicationId }),
                ).toString('base64url'),
            },
            errors: { cursor: ['Invalid cursor'] },
        },
        { input: { applicationId: context.applicationId }, errors: { _root: ['Unrecognized key: "applicationId"'] } },
        { input: null, errors: { _root: ['Invalid input: expected object, received null'] } },
    ])('rejects invalid transaction query %j before reading', async ({ input, errors }) => {
        const repository = givenPaymentHttpRepository()

        await expectPaymentHttpError(getTransactions(context, input, repository), new ValidationError(errors))
        expectPaymentHttpRepositoryCalls(repository)
    })

    it('propagates transaction listing errors', async () => {
        const repository = givenPaymentHttpRepository()
        const error = new Error('Transaction listing failed')
        repository.listTransactions.mockRejectedValueOnce(error)

        await expect(getTransactions(context, {}, repository)).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { listTransactions: [[context.applicationId, 21, undefined]] })
    })
})

describe('getApplicationTransaction', () => {
    it.each([{ amount: Number.MAX_SAFE_INTEGER }, { feeAmount: Number.MAX_SAFE_INTEGER }])(
        'rejects stored ngwee that cannot round-trip through public kwacha: %j',
        async (changes) => {
            const repository = givenPaymentHttpRepository()
            const transaction = givenPaymentHttpTransaction(changes)
            repository.getTransaction.mockResolvedValueOnce(transaction)

            await expect(getApplicationTransaction(context, transaction.id, repository)).rejects.toStrictEqual(
                new Error('Money amount cannot be represented exactly'),
            )
            expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[context.applicationId, transaction.id]] })
        },
    )

    it.each(['collection', 'payout'] as const)(
        'returns the complete immutable %s transaction from the authenticated application',
        async (type) => {
            const repository = givenPaymentHttpRepository()
            const transaction = Object.freeze(
                givenPaymentHttpTransaction({
                    type,
                    amount: Number.MAX_SAFE_INTEGER - 1,
                    feeAmount: 125,
                    operator: 'mtn',
                }),
            )
            repository.getTransaction.mockResolvedValueOnce(transaction)

            await expect(getApplicationTransaction(context, transaction.id, repository)).resolves.toStrictEqual({
                message: 'Ok',
                data: { transaction: givenPaymentHttpResponse(transaction) },
            })
            expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[context.applicationId, transaction.id]] })
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        },
    )

    it.each(['', 'invalid', `${givenPaymentHttpTransaction().id} `])(
        'rejects invalid transaction identifier %p before reading',
        async (transactionId) => {
            const repository = givenPaymentHttpRepository()

            await expectPaymentHttpError(
                getApplicationTransaction(context, transactionId, repository),
                new ValidationError({ transactionId: ['Invalid UUID'] }),
            )
            expectPaymentHttpRepositoryCalls(repository)
        },
    )

    it('returns not found when the transaction is absent from the authenticated application', async () => {
        const repository = givenPaymentHttpRepository()
        const transaction = givenPaymentHttpTransaction()
        const otherContext = givenPaymentHttpContext({ applicationId: '00000000-0000-4000-8000-000000000006' })
        repository.getTransaction.mockResolvedValueOnce(null)

        await expectPaymentHttpError(
            getApplicationTransaction(otherContext, transaction.id, repository),
            new NotFoundError(),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [
                {
                    message: 'Transaction lookup rejected for missing or unowned transaction',
                    applicationId: otherContext.applicationId,
                    transactionId: transaction.id,
                },
            ],
        ])
        expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[otherContext.applicationId, transaction.id]] })
    })

    it('propagates transaction read errors', async () => {
        const repository = givenPaymentHttpRepository()
        const transaction = givenPaymentHttpTransaction()
        const error = new Error('Transaction read failed')
        repository.getTransaction.mockRejectedValueOnce(error)

        await expect(getApplicationTransaction(context, transaction.id, repository)).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[context.applicationId, transaction.id]] })
    })
})
