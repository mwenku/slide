import { deliverPaymentWebhook } from '../../../src/clients/webhookClient'
import {
    expectCompletedJob,
    expectRetriedJob,
    givenApplication,
    givenClaimedJob,
    givenDeliveryJob,
    givenPartner,
    givenPayment,
    givenPaymentLookup,
    givenWebhookPayload,
    givenWorker,
    workerTime,
} from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))

beforeEach(() => {
    jest.clearAllMocks()
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

function givenDelivery(
    payment: ReturnType<typeof givenPayment> | null = givenPayment({ status: 'successful' }),
    job = givenDeliveryJob(),
) {
    const fixture = givenWorker()
    givenClaimedJob(fixture, job)
    fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
    return { ...fixture, job }
}

function expectNoPaymentChanges(fixture: ReturnType<typeof givenWorker>) {
    expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
    expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
    expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
}

function expectRejectedDelivery(fixture: ReturnType<typeof givenDelivery>) {
    expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(fixture.job)]])
    expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
    expectNoPaymentChanges(fixture)
    expectRetriedJob(fixture, fixture.job)
}

describe('PaymentWorker webhook delivery', () => {
    it.each([1n, 1050n, BigInt(Number.MAX_SAFE_INTEGER) - 1n])(
        'delivers public kwacha for %s stored ngwee',
        async (amount) => {
            const payment = givenPayment({ status: 'successful', amount, feeAmount: amount })
            const job = givenDeliveryJob({ payload: givenWebhookPayload(payment) })
            const fixture = givenDelivery(payment, job)
            jest.mocked(deliverPaymentWebhook).mockResolvedValueOnce(undefined)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([
                [{ eventId: job.id, url: job.destination, secretEncrypted: job.secretEncrypted, payload: job.payload }],
            ])
            expectNoPaymentChanges(fixture)
            expectCompletedJob(fixture, job)
        },
    )

    it('completes a webhook successfully on its third and final automatic attempt', async () => {
        const fixture = givenDelivery(givenPayment({ status: 'successful' }), givenDeliveryJob({ attempts: 2 }))
        jest.mocked(deliverPaymentWebhook).mockResolvedValueOnce(undefined)

        await fixture.worker.processNext()

        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([
            [
                {
                    eventId: fixture.job.id,
                    url: fixture.job.destination,
                    secretEncrypted: fixture.job.secretEncrypted,
                    payload: fixture.job.payload,
                },
            ],
        ])
        expectNoPaymentChanges(fixture)
        expectCompletedJob(fixture, fixture.job)
    })

    it.each([
        { type: 'collection', status: 'successful' },
        { type: 'collection', status: 'failed' },
        { type: 'payout', status: 'successful' },
        { type: 'payout', status: 'failed' },
    ] as const)(
        'reloads the $type configuration before delivering the exact $status event',
        async ({ type, status }) => {
            const destination =
                type === 'collection' ? 'https://hooks.example.com/collections' : 'https://hooks.example.com/payouts'
            const application = givenApplication({
                collectionWebhookUrl: type === 'collection' ? destination : null,
                payoutWebhookUrl: type === 'payout' ? destination : null,
            })
            const payment = givenPayment({ type, status, submissionAttempted: true, application })
            const job = givenDeliveryJob({ destination, payload: givenWebhookPayload(payment) })
            const fixture = givenDelivery(payment, job)
            jest.mocked(deliverPaymentWebhook).mockResolvedValueOnce(undefined)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([
                [{ eventId: job.id, url: destination, secretEncrypted: job.secretEncrypted, payload: job.payload }],
            ])
            expect(fixture.database.payment.findUnique.mock.invocationCallOrder[0]).toBeLessThan(
                jest.mocked(deliverPaymentWebhook).mock.invocationCallOrder[0],
            )
            expect(jest.mocked(deliverPaymentWebhook).mock.invocationCallOrder[0]).toBeLessThan(
                fixture.database.outboxJob.updateMany.mock.invocationCallOrder[1],
            )
            expectNoPaymentChanges(fixture)
            expectCompletedJob(fixture, job)
        },
    )

    it.each([
        { payload: true },
        { payload: 1 },
        { payload: 'invalid' },
        { payload: [] },
        { payload: {} },
        { payload: { payment: givenWebhookPayload().payment } },
        { payload: { type: 'collection.successful' } },
        { payload: { ...givenWebhookPayload(), type: 'collection.created' } },
        { payload: { ...givenWebhookPayload(), type: 'payout.unknown' } },
        { payload: { ...givenWebhookPayload(), type: 'payout.successful' } },
        { payload: { ...givenWebhookPayload(), type: 'collection.failed' } },
        { payload: { ...givenWebhookPayload(), metadata: { authorization: 'private-value' } } },
    ])('never delivers a malformed or unexpected event %j', async ({ payload }) => {
        const fixture = givenDelivery(givenPayment({ status: 'successful' }), givenDeliveryJob({ payload }))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRejectedDelivery(fixture)
    })

    it.each([
        { field: 'id', value: 'invalid' },
        { field: 'partnerId', value: 'invalid' },
        { field: 'applicationId', value: 'invalid' },
        { field: 'type', value: 'deposit' },
        { field: 'status', value: 'success' },
        { field: 'status', value: 'created' },
        { field: 'status', value: 'pending' },
        { field: 'amount', value: 0 },
        { field: 'amount', value: -1 },
        { field: 'amount', value: 1.005 },
        { field: 'amount', value: Number.MAX_SAFE_INTEGER + 1 },
        { field: 'amount', value: '1500' },
        { field: 'feeAmount', value: -1 },
        { field: 'feeAmount', value: 1.005 },
        { field: 'feeAmount', value: Number.MAX_SAFE_INTEGER + 1 },
        { field: 'feeAmount', value: '15' },
        { field: 'feeApplied', value: 'false' },
        { field: 'currency', value: 'USD' },
        { field: 'reference', value: '' },
        { field: 'reference', value: 'A'.repeat(101) },
        { field: 'phoneNumber', value: '+26097712345' },
        { field: 'operator', value: 'unknown' },
        { field: 'providerReference', value: '' },
        { field: 'providerReference', value: 'A'.repeat(201) },
        { field: 'sandbox', value: 'false' },
        { field: 'createdAt', value: '2026-12-21' },
        { field: 'updatedAt', value: 'invalid' },
    ])('never delivers malformed nested payment $field value $value', async ({ field, value }) => {
        const payload = givenWebhookPayload()
        const job = givenDeliveryJob({ payload: { ...payload, payment: { ...payload.payment, [field]: value } } })
        const fixture = givenDelivery(givenPayment({ status: 'successful' }), job)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRejectedDelivery(fixture)
    })

    it.each([
        'id',
        'partnerId',
        'applicationId',
        'type',
        'status',
        'amount',
        'feeAmount',
        'feeApplied',
        'currency',
        'reference',
        'phoneNumber',
        'operator',
        'providerReference',
        'sandbox',
        'createdAt',
        'updatedAt',
    ])('never delivers a nested payment missing %s', async (field) => {
        const payload = givenWebhookPayload()
        const payment: Record<string, string | number | boolean | null> = payload.payment
        delete payment[field]
        const fixture = givenDelivery(givenPayment({ status: 'successful' }), givenDeliveryJob({ payload }))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRejectedDelivery(fixture)
    })

    it.each([
        'idempotencyKey',
        'requestDigest',
        'submissionAttempted',
        'collateralReserved',
        'collateralApplied',
        'application',
        'partner',
        'metadata',
    ])('never delivers an unexpected nested payment %s', async (field) => {
        const payload = givenWebhookPayload()
        const job = givenDeliveryJob({
            payload: { ...payload, payment: { ...payload.payment, [field]: 'private-value' } },
        })
        const fixture = givenDelivery(givenPayment({ status: 'successful' }), job)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRejectedDelivery(fixture)
    })

    it.each(['createdAt', 'updatedAt'])(
        'never delivers a Date object instead of an ISO string for %s',
        async (field) => {
            const payload = givenWebhookPayload()
            Object.assign(payload.payment, { [field]: workerTime })
            const fixture = givenDelivery(givenPayment({ status: 'successful' }), givenDeliveryJob({ payload }))

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectRejectedDelivery(fixture)
        },
    )

    it.each([
        { applicationActive: false, partnerActive: true },
        { applicationActive: true, partnerActive: false },
        { applicationActive: false, partnerActive: false },
    ])(
        'refuses delivery for application $applicationActive and partner $partnerActive',
        async ({ applicationActive, partnerActive }) => {
            const fixture = givenDelivery(
                givenPayment({
                    status: 'successful',
                    application: givenApplication({ active: applicationActive }),
                    partner: givenPartner({ active: partnerActive }),
                }),
            )

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(fixture.job)]])
            expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
            expectNoPaymentChanges(fixture)
            expectRetriedJob(fixture, fixture.job)
        },
    )

    describe.each(['collection', 'payout'] as const)('%s configuration changes', (type) => {
        it.each([null, 'https://hooks.example.com/replacement'])(
            'refuses a current URL of %p that differs from the snapshot',
            async (currentUrl) => {
                const application = givenApplication(
                    type === 'collection' ? { collectionWebhookUrl: currentUrl } : { payoutWebhookUrl: currentUrl },
                )
                const destination =
                    type === 'collection'
                        ? 'https://hooks.example.com/collections'
                        : 'https://hooks.example.com/payouts'
                const fixture = givenDelivery(
                    givenPayment({ type, status: 'successful', application }),
                    givenDeliveryJob({ destination }),
                )

                await expect(fixture.worker.processNext()).resolves.toBeUndefined()

                expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([
                    [givenPaymentLookup(fixture.job)],
                ])
                expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
                expectNoPaymentChanges(fixture)
                expectRetriedJob(fixture, fixture.job)
            },
        )

        it.each([null, 'rotated-encrypted-webhook-secret'])(
            'refuses a current encrypted secret of %p that differs from the snapshot',
            async (webhookSecretEncrypted) => {
                const application = givenApplication({ webhookSecretEncrypted })
                const destination =
                    type === 'collection'
                        ? 'https://hooks.example.com/collections'
                        : 'https://hooks.example.com/payouts'
                const fixture = givenDelivery(
                    givenPayment({ type, status: 'successful', application }),
                    givenDeliveryJob({ destination }),
                )

                await expect(fixture.worker.processNext()).resolves.toBeUndefined()

                expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([
                    [givenPaymentLookup(fixture.job)],
                ])
                expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
                expectNoPaymentChanges(fixture)
                expectRetriedJob(fixture, fixture.job)
            },
        )
    })

    it.each([
        { destination: null },
        { destination: '' },
        { secretEncrypted: null },
        { secretEncrypted: '' },
        { payload: null },
        { payload: false },
        { payload: 0 },
        { payload: '' },
    ])('rejects missing or empty snapshotted delivery data %j before loading payment', async (changes) => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture, givenDeliveryJob(changes))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
        expectNoPaymentChanges(fixture)
        expectRetriedJob(fixture, job)
    })

    it('refuses delivery when the payment is absent', async () => {
        const fixture = givenDelivery(null)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(fixture.job)]])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
        expectNoPaymentChanges(fixture)
        expectRetriedJob(fixture, fixture.job)
    })

    it('retries a failed configuration reload without exposing its error or attempting delivery', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture, givenDeliveryJob())
        fixture.database.payment.findUnique.mockRejectedValueOnce(new Error('Database password: private-value'))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
        expectNoPaymentChanges(fixture)
        expectRetriedJob(fixture, job)
    })

    it.each([
        { attempts: 0, delay: 2000, status: 'queued' },
        { attempts: 1, delay: 4000, status: 'queued' },
        { attempts: 2, delay: 8000, status: 'dead' },
    ])(
        'sanitizes a delivery exception at attempt $attempts and writes status $status',
        async ({ attempts, delay, status }) => {
            const fixture = givenDelivery(givenPayment({ status: 'successful' }), givenDeliveryJob({ attempts }))
            jest.mocked(deliverPaymentWebhook).mockRejectedValueOnce(new Error('Authorization: private-webhook-secret'))

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(fixture.job)]])
            expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([
                [
                    {
                        eventId: fixture.job.id,
                        url: fixture.job.destination,
                        secretEncrypted: fixture.job.secretEncrypted,
                        payload: fixture.job.payload,
                    },
                ],
            ])
            expectNoPaymentChanges(fixture)
            expectRetriedJob(fixture, fixture.job, delay, status)
        },
    )
})
