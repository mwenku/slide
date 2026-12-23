import type { ProviderResult } from '@slide/core'
import {
    expectCompletedJob,
    expectDeferredJob,
    expectRetriedJob,
    givenApplication,
    givenClaimedJob,
    givenJob,
    givenNotification,
    givenPartner,
    givenPayment,
    givenPaymentLookup,
    givenProviderRequest,
    givenProviderWorker,
    givenSubmissionClaim,
    givenWorker,
    workerTime,
} from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

function givenSubmission(payment: ReturnType<typeof givenPayment>, result: unknown, job = givenJob()) {
    const fixture = givenProviderWorker()
    fixture.provider.sandbox = payment.sandbox
    givenClaimedJob(fixture, job)
    const response = result as ProviderResult
    fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
    fixture.providers.get.mockReturnValueOnce(fixture.provider)
    if (payment.submissionAttempted) {
        fixture.provider.getStatus.mockResolvedValueOnce(response)
        return { ...fixture, job }
    }
    fixture.database.payment.updateMany.mockResolvedValueOnce({ count: 1 })
    if (payment.type === 'collection') {
        fixture.provider.collect.mockResolvedValueOnce(response)
        return { ...fixture, job }
    }
    fixture.provider.payout.mockResolvedValueOnce(response)
    return { ...fixture, job }
}

function expectNoSubmission(fixture: ReturnType<typeof givenProviderWorker>) {
    expect(fixture.provider.collect.mock.calls).toStrictEqual([])
    expect(fixture.provider.payout.mock.calls).toStrictEqual([])
    expect(fixture.provider.parseNotification.mock.calls).toStrictEqual([])
}

function expectProviderCalls(
    fixture: ReturnType<typeof givenProviderWorker>,
    payment: ReturnType<typeof givenPayment>,
) {
    const { submissionAttempted, type } = payment
    expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup()]])
    expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
    expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual(
        submissionAttempted ? [] : [[givenSubmissionClaim(payment)]],
    )
    expect(fixture.provider.collect.mock.calls).toStrictEqual(
        !submissionAttempted && type === 'collection' ? [[givenProviderRequest(payment)]] : [],
    )
    expect(fixture.provider.payout.mock.calls).toStrictEqual(
        !submissionAttempted && type === 'payout' ? [[givenProviderRequest(payment)]] : [],
    )
    expect(fixture.provider.getStatus.mock.calls).toStrictEqual(
        submissionAttempted ? [[payment.providerReference ?? payment.id, payment.type]] : [],
    )
    expect(fixture.provider.parseNotification.mock.calls).toStrictEqual([])
}

describe('PaymentWorker first submission', () => {
    it.each([
        { type: 'collection', status: 'created', resultStatus: 'successful' },
        { type: 'collection', status: 'created', resultStatus: 'failed' },
        { type: 'collection', status: 'unknown', resultStatus: 'successful' },
        { type: 'collection', status: 'unknown', resultStatus: 'failed' },
        { type: 'payout', status: 'created', resultStatus: 'successful' },
        { type: 'payout', status: 'created', resultStatus: 'failed' },
        { type: 'payout', status: 'unknown', resultStatus: 'successful' },
        { type: 'payout', status: 'unknown', resultStatus: 'failed' },
    ] as const)(
        'claims a never-attempted $status $type before sending and persists $resultStatus',
        async ({ type, status, resultStatus }) => {
            const payment = givenPayment({
                type,
                status,
                operator: type === 'payout' ? 'mtn' : 'airtel',
                sandbox: true,
            })
            const result = { reference: 'provider-reference', status: resultStatus }
            const fixture = givenSubmission(payment, result)
            const submission = type === 'collection' ? fixture.provider.collect : fixture.provider.payout

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
                [givenNotification(payment, result)],
            ])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expect(fixture.database.payment.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
                submission.mock.invocationCallOrder[0],
            )
            expect(submission.mock.invocationCallOrder[0]).toBeLessThan(
                fixture.payments.applyProviderNotification.mock.invocationCallOrder[0],
            )
            expect(fixture.payments.applyProviderNotification.mock.invocationCallOrder[0]).toBeLessThan(
                fixture.database.outboxJob.updateMany.mock.invocationCallOrder[1],
            )
            expectCompletedJob(fixture, fixture.job)
        },
    )

    it.each([0, 2])('never sends when the payment submission claim affects %p rows', async (count) => {
        const fixture = givenProviderWorker()
        const job = givenClaimedJob(fixture)
        const payment = givenPayment({ status: 'unknown' })
        fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.providers.get.mockReturnValueOnce(fixture.provider)
        fixture.database.payment.updateMany.mockResolvedValueOnce({ count })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(payment)]])
        expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
        expectNoSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
        expectRetriedJob(fixture, job)
    })

    it('does not send after a submission marker write fails and stores only the sanitized job error', async () => {
        const fixture = givenProviderWorker()
        const job = givenClaimedJob(fixture)
        const payment = givenPayment()
        fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.providers.get.mockReturnValueOnce(fixture.provider)
        fixture.database.payment.updateMany.mockRejectedValueOnce(new Error('Secret marker write failure'))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(payment)]])
        expectNoSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
        expectRetriedJob(fixture, job)
    })

    it.each([
        { deactivated: 'application', type: 'collection' },
        { deactivated: 'partner', type: 'payout' },
    ] as const)(
        'does not send $type when $deactivated deactivation makes the submission claim affect zero rows',
        async ({ deactivated, type }) => {
            const fixture = givenProviderWorker()
            const job = givenClaimedJob(fixture)
            const payment = givenPayment({ type, collateralReserved: type === 'payout' })
            fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
            fixture.providers.get.mockReturnValueOnce(fixture.provider)
            fixture.database.payment.updateMany.mockImplementationOnce(async () => {
                payment[deactivated].active = false
                return { count: 0 }
            })

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(payment)]])
            expectNoSubmission(fixture)
            expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
            expectRetriedJob(fixture, job)
        },
    )
})

describe.each(['collection', 'payout'] as const)('PaymentWorker strict %s requests', (type) => {
    it.each([
        { id: 'invalid' },
        { amount: 0n },
        { amount: -1n },
        { amount: BigInt(Number.MAX_SAFE_INTEGER) + 1n },
        { currency: 'USD' },
        { reference: '' },
        { reference: ' \t\n' },
        { reference: 'A'.repeat(101) },
        { phoneNumber: '+26097712345' },
        { operator: 'unknown' },
    ])('never claims or sends malformed payment instructions %p', async (changes) => {
        const fixture = givenProviderWorker()
        const job = givenClaimedJob(fixture)
        const payment = { ...givenPayment({ type }), ...changes }
        fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.providers.get.mockReturnValueOnce(fixture.provider)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expectNoSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
        expectRetriedJob(fixture, job)
    })

    it('sends only the exact validated request with a trimmed reference', async () => {
        const payment = givenPayment({ type, reference: ' order-123 ' })
        const result = { reference: 'provider-reference', status: 'successful' as const }
        const fixture = givenSubmission(payment, result)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectProviderCalls(fixture, { ...payment, reference: 'order-123' })
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
            [givenNotification(payment, result)],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expectCompletedJob(fixture, fixture.job)
    })
})

describe.each(['collect', 'payout', 'getStatus'] as const)('PaymentWorker strict %s results', (operation) => {
    it.each([
        { result: undefined },
        { result: null },
        { result: [] },
        { result: 'successful' },
        { result: {} },
        { result: { status: 'successful' } },
        { result: { reference: 'provider-reference' } },
        { result: { reference: '', status: 'successful' } },
        { result: { reference: 'A'.repeat(201), status: 'successful' } },
        { result: { reference: 123, status: 'successful' } },
        { result: { reference: 'provider-reference', status: 'created' } },
        { result: { reference: 'provider-reference', status: 'success' } },
        { result: { reference: 'provider-reference', status: 'successful', amount: 1500 } },
        {
            result: {
                reference: 'provider-reference',
                status: 'pending',
                metadata: { authorization: 'private-value' },
            },
        },
    ])('marks unknown and retries malformed results before notification projection %j', async ({ result }) => {
        const payment = givenPayment({
            type: operation === 'payout' ? 'payout' : 'collection',
            submissionAttempted: operation === 'getStatus',
        })
        const fixture = givenSubmission(payment, result)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectProviderCalls(fixture, payment)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
        expectRetriedJob(fixture, fixture.job)
    })
})

describe('PaymentWorker strict status lookup references', () => {
    it.each(['A', 'A'.repeat(200)])('preserves the exact valid reference %p', async (providerReference) => {
        const payment = givenPayment({ submissionAttempted: true, providerReference })
        const result = { reference: providerReference, status: 'successful' as const }
        const fixture = givenSubmission(payment, result)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectProviderCalls(fixture, payment)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
            [givenNotification(payment, result)],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expectCompletedJob(fixture, fixture.job)
    })

    it.each([
        { providerReference: '' },
        { providerReference: 'A'.repeat(201) },
        { providerReference: null, id: '' },
        { providerReference: null, id: 'A'.repeat(201) },
    ])('never looks up a malformed reference %j', async (changes) => {
        const fixture = givenProviderWorker()
        const job = givenClaimedJob(fixture)
        const payment = givenPayment({ submissionAttempted: true, ...changes })
        fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.providers.get.mockReturnValueOnce(fixture.provider)

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expectNoSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
        expectRetriedJob(fixture, job)
    })
})

describe('PaymentWorker status recovery', () => {
    it.each([undefined, 180000])(
        'uses provider polling interval %p without consuming a failed enquiry attempt',
        async (pollIntervalMs) => {
            const payment = givenPayment({ status: 'pending', submissionAttempted: true })
            const result = { reference: payment.id, status: 'pending' as const }
            const fixture = givenSubmission(payment, result)
            fixture.provider.pollIntervalMs = pollIntervalMs

            await fixture.worker.processNext()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
                [givenNotification(payment, result)],
            ])
            expectDeferredJob(fixture, fixture.job, pollIntervalMs ?? 30000)
        },
    )

    it('keeps polling a pending payout at the failure boundary without consuming its final failure attempt', async () => {
        const payment = givenPayment({
            type: 'payout',
            status: 'unknown',
            submissionAttempted: true,
            collateralReserved: true,
        })
        const result = { reference: payment.id, status: 'pending' as const }
        const job = givenJob({ attempts: 9 })
        const fixture = givenSubmission(payment, result, job)

        await fixture.worker.processNext()

        expectProviderCalls(fixture, payment)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
            [givenNotification(payment, result)],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expectDeferredJob(fixture, job)
        expect(payment.collateralReserved).toBe(true)
    })

    it.each([false, true])(
        'does no provider operation after an environment change for submissionAttempted %p',
        async (submissionAttempted) => {
            const fixture = givenProviderWorker()
            const job = givenClaimedJob(fixture)
            const payment = givenPayment({
                type: 'payout',
                status: 'unknown',
                submissionAttempted,
                sandbox: true,
                collateralReserved: true,
            })
            fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
            fixture.providers.get.mockReturnValueOnce(fixture.provider)

            await fixture.worker.processNext()

            expect(fixture.providers.get.mock.calls).toStrictEqual([[payment.operator, payment.type]])
            expectNoSubmission(fixture)
            expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
            expectRetriedJob(fixture, job)
            expect(payment.collateralReserved).toBe(true)
        },
    )

    it.each([
        {
            type: 'collection',
            status: 'created',
            providerReference: null,
            applicationActive: true,
            partnerActive: true,
            resultStatus: 'successful',
        },
        {
            type: 'collection',
            status: 'pending',
            providerReference: 'original-provider-reference',
            applicationActive: false,
            partnerActive: true,
            resultStatus: 'failed',
        },
        {
            type: 'collection',
            status: 'unknown',
            providerReference: null,
            applicationActive: true,
            partnerActive: false,
            resultStatus: 'successful',
        },
        {
            type: 'payout',
            status: 'created',
            providerReference: 'original-provider-reference',
            applicationActive: false,
            partnerActive: false,
            resultStatus: 'failed',
        },
        {
            type: 'payout',
            status: 'pending',
            providerReference: null,
            applicationActive: true,
            partnerActive: true,
            resultStatus: 'successful',
        },
        {
            type: 'payout',
            status: 'unknown',
            providerReference: 'original-provider-reference',
            applicationActive: true,
            partnerActive: true,
            resultStatus: 'failed',
        },
    ] as const)(
        'queries status without resubmitting an attempted $status $type',
        async ({ type, status, providerReference, applicationActive, partnerActive, resultStatus }) => {
            const payment = givenPayment({
                type,
                status,
                providerReference,
                submissionAttempted: true,
                application: givenApplication({ active: applicationActive }),
                partner: givenPartner({ active: partnerActive }),
            })
            const result = { reference: providerReference ?? payment.id, status: resultStatus }
            const fixture = givenSubmission(payment, result)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
                [givenNotification(payment, result)],
            ])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expectCompletedJob(fixture, fixture.job)
        },
    )

    it.each([
        { type: 'collection', submissionAttempted: false, status: 'pending' },
        { type: 'collection', submissionAttempted: false, status: 'unknown' },
        { type: 'collection', submissionAttempted: true, status: 'pending' },
        { type: 'collection', submissionAttempted: true, status: 'unknown' },
        { type: 'payout', submissionAttempted: false, status: 'pending' },
        { type: 'payout', submissionAttempted: false, status: 'unknown' },
        { type: 'payout', submissionAttempted: true, status: 'pending' },
        { type: 'payout', submissionAttempted: true, status: 'unknown' },
    ] as const)(
        'polls $status from $type with submissionAttempted $submissionAttempted without consuming a failure',
        async ({ type, submissionAttempted, status }) => {
            const payment = givenPayment({
                type,
                status: submissionAttempted ? 'unknown' : 'created',
                submissionAttempted,
            })
            const result = { reference: 'provider-reference', status }
            const fixture = givenSubmission(payment, result)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
                [givenNotification(payment, result)],
            ])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expectDeferredJob(fixture, fixture.job)
        },
    )

    it.each([false, true])(
        'retries notification persistence failure with submissionAttempted %p',
        async (submissionAttempted) => {
            const payment = givenPayment({ submissionAttempted })
            const result = { reference: 'provider-reference', status: 'successful' as const }
            const fixture = givenSubmission(payment, result)
            fixture.payments.applyProviderNotification.mockRejectedValueOnce(new Error('Private notification payload'))

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
                [givenNotification(payment, result)],
            ])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
            expectRetriedJob(fixture, fixture.job)
        },
    )

    it.each(['collect', 'payout', 'getStatus'] as const)(
        'marks unknown and retries a rejected %s without sending a notification or blindly resubmitting',
        async (operation) => {
            const fixture = givenProviderWorker()
            const job = givenClaimedJob(fixture)
            const payment = givenPayment({
                type: operation === 'payout' ? 'payout' : 'collection',
                status: operation === 'getStatus' ? 'unknown' : 'created',
                submissionAttempted: operation === 'getStatus',
                providerReference: 'original-provider-reference',
            })
            fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
            fixture.providers.get.mockReturnValueOnce(fixture.provider)
            if (!payment.submissionAttempted) {
                fixture.database.payment.updateMany.mockResolvedValueOnce({ count: 1 })
            }
            fixture.provider[operation].mockRejectedValueOnce(new Error('Provider authorization: private-value'))

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectProviderCalls(fixture, payment)
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
            expectRetriedJob(fixture, job)
        },
    )
})

describe('PaymentWorker unavailable payments and applications', () => {
    it.each([null, 'successful', 'failed'] as const)(
        'completes a missing or terminal payment %p without consulting providers',
        async (status) => {
            const fixture = givenProviderWorker()
            const job = givenClaimedJob(fixture)
            fixture.database.payment.findUnique.mockResolvedValueOnce(status ? givenPayment({ status }) : null)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.providers.get.mock.calls).toStrictEqual([])
            expectNoSubmission(fixture)
            expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expectCompletedJob(fixture, job)
        },
    )

    it.each([
        { applicationActive: false, partnerActive: true, type: 'collection', status: 'created' },
        { applicationActive: true, partnerActive: false, type: 'collection', status: 'unknown' },
        { applicationActive: false, partnerActive: false, type: 'payout', status: 'created' },
        { applicationActive: false, partnerActive: true, type: 'payout', status: 'unknown' },
    ] as const)(
        'retries an unattempted $type for application $applicationActive and partner $partnerActive without notification or submission',
        async ({ applicationActive, partnerActive, type, status }) => {
            const fixture = givenProviderWorker()
            const job = givenClaimedJob(fixture)
            const payment = givenPayment({
                type,
                status,
                collateralReserved: type === 'payout',
                application: givenApplication({ active: applicationActive }),
                partner: givenPartner({ active: partnerActive }),
            })
            fixture.database.payment.findUnique.mockResolvedValueOnce(payment)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.providers.get.mock.calls).toStrictEqual([])
            expectNoSubmission(fixture)
            expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expectDeferredJob(fixture, job)
        },
    )
})

describe('PaymentProviders unavailable operator behavior', () => {
    it.each([
        { operator: 'airtel', submissionAttempted: false },
        { operator: 'airtel', submissionAttempted: true },
        { operator: 'mtn', submissionAttempted: false },
        { operator: 'mtn', submissionAttempted: true },
    ] as const)(
        'retries actual unavailable $operator providers with submissionAttempted $submissionAttempted',
        async ({ operator, submissionAttempted }) => {
            const fixture = givenWorker()
            const job = givenClaimedJob(fixture)
            const payment = givenPayment({ operator, submissionAttempted, status: 'unknown' })
            fixture.database.payment.findUnique.mockResolvedValueOnce(payment)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[payment.id]])
            expectRetriedJob(fixture, job)
        },
    )
})
