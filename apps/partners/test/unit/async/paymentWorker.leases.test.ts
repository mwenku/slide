import { deliverPaymentWebhook } from '../../../src/clients/webhookClient'
import {
    expectCompletedJob,
    expectRetriedJob,
    givenClaimedJob,
    givenDeliveryJob,
    givenExhaustedJobUpdate,
    givenJob,
    givenJobClaim,
    givenJobSelection,
    givenLeaseToken,
    givenPayment,
    givenPaymentLookup,
    givenProviderWorker,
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

describe('PaymentWorker job leases', () => {
    it('does nothing when no eligible job exists', async () => {
        const { worker, database, payments } = givenWorker()
        database.outboxJob.findFirst.mockResolvedValueOnce(null)

        await expect(worker.processNext()).resolves.toBeUndefined()

        expect(database.outboxJob.findFirst.mock.calls).toStrictEqual([
            [{ where: givenJobSelection(), orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] }],
        ])
        expect(database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(database.payment.updateMany.mock.calls).toStrictEqual([])
        expect(payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it.each(['queued', 'processing'] as const)(
        'claims a %s job using the complete eligibility predicate and a fresh lease',
        async (status) => {
            const fixture = givenWorker()
            const job = givenClaimedJob(
                fixture,
                givenJob({
                    status,
                    attempts: 2,
                    lockedAt: new Date('2026-12-21T11:58:59.999Z'),
                    leaseToken: '00000000-0000-4000-8000-000000000099',
                    lastError: 'Previous failure',
                }),
            )
            fixture.database.payment.findUnique.mockResolvedValueOnce(null)

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([
                [{ where: givenJobSelection(), orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] }],
            ])
            expect(givenLeaseToken(fixture)).not.toBe(job.leaseToken)
            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
            expectCompletedJob(fixture, job)
        },
    )

    it.each([0, 2])('does not process a job when its compare-and-swap claim returns %p', async (count) => {
        const fixture = givenWorker()
        const job = givenJob()
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
        fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
            [givenJobClaim(job, givenLeaseToken(fixture))],
        ])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it('preserves a job selection failure without trying to claim or retry a job', async () => {
        const fixture = givenWorker()
        const error = new Error('Job selection failed')
        fixture.database.outboxJob.findFirst.mockRejectedValueOnce(error)

        await expect(fixture.worker.processNext()).rejects.toBe(error)

        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it('preserves a claim failure without processing or rewriting the unclaimed job', async () => {
        const fixture = givenWorker()
        const job = givenJob()
        const error = new Error('Job claim failed')
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
        fixture.database.outboxJob.updateMany.mockRejectedValueOnce(error)

        await expect(fixture.worker.processNext()).rejects.toBe(error)

        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
            [givenJobClaim(job, givenLeaseToken(fixture))],
        ])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it('does not retry an unowned job when the lease-guarded completion updates no rows', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(null)
        fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectCompletedJob(fixture, job)
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it('completes a terminal payment on the final permitted job attempt', async () => {
        const fixture = givenProviderWorker()
        const job = givenClaimedJob(fixture, givenJob({ attempts: 9 }))
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment({ status: 'successful' }))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.providers.get.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expectCompletedJob(fixture, job)
    })
})

describe('PaymentWorker retries', () => {
    it.each([
        { attempts: 0, delay: 2000, status: 'queued' },
        { attempts: 1, delay: 4000, status: 'queued' },
        { attempts: 7, delay: 256000, status: 'queued' },
        { attempts: 8, delay: 300000, status: 'queued' },
        { attempts: 9, delay: 300000, status: 'dead' },
    ])(
        'requeues or exhausts attempt $attempts with delay $delay and status $status',
        async ({ attempts, delay, status }) => {
            const fixture = givenWorker()
            const job = givenClaimedJob(fixture, givenJob({ attempts }))
            fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())

            await expect(fixture.worker.processNext()).resolves.toBeUndefined()

            expectRetriedJob(fixture, job, delay, status)
            expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
            expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
            expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
            expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[job.paymentId]])
        },
    )

    it('sanitizes a payment lookup error without marking an unread payment unknown', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockRejectedValueOnce(new Error('Database password: private-value'))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRetriedJob(fixture, job)
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([[givenPaymentLookup(job)]])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
    })

    it('sanitizes failure to mark the payment unknown and still schedules the job retry', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())
        fixture.payments.markUnknown.mockRejectedValueOnce(new Error('Secret token: private-value'))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRetriedJob(fixture, job)
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[job.paymentId]])
    })

    it('retries a completion write failure using the same lease and a sanitized error', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(null)
        fixture.database.outboxJob.updateMany.mockRejectedValueOnce(new Error('Completion password: private-value'))

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        const leaseToken = givenLeaseToken(fixture)
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
            [givenJobClaim(job, leaseToken)],
            [
                {
                    where: { id: job.id, status: 'processing', leaseToken },
                    data: { status: 'completed', lockedAt: null, leaseToken: null, lastError: null },
                },
            ],
            [
                {
                    where: { id: job.id, status: 'processing', leaseToken },
                    data: {
                        status: 'queued',
                        availableAt: new Date('2026-12-21T12:00:02.000Z'),
                        lockedAt: null,
                        leaseToken: null,
                        lastError: 'Payment submission requires attention',
                    },
                },
            ],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
    })

    it('preserves a retry write exception after attempting only the lease-guarded retry', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        const error = new Error('Retry write failed')
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())
        fixture.database.outboxJob.updateMany.mockRejectedValueOnce(error)

        await expect(fixture.worker.processNext()).rejects.toBe(error)

        expectRetriedJob(fixture, job)
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[job.paymentId]])
    })

    it('does not try to reclaim a job when its lease-guarded retry updates no rows', async () => {
        const fixture = givenWorker()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())
        fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expectRetriedJob(fixture, job)
        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([
            [{ where: givenJobSelection(), orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] }],
        ])
    })
})

describe.each(['submitPayment', 'deliverWebhook'] as const)('PaymentWorker exhausted %s jobs', (type) => {
    const attemptLimit = type === 'deliverWebhook' ? 3 : 10
    it.each([
        { status: 'queued', attempts: attemptLimit },
        { status: 'queued', attempts: attemptLimit + 1 },
        { status: 'processing', attempts: attemptLimit },
        { status: 'processing', attempts: attemptLimit + 1 },
    ] as const)('marks $status attempt $attempts dead without claiming or processing', async ({ status, attempts }) => {
        const fixture = givenProviderWorker()
        const job = givenJob({
            ...(type === 'deliverWebhook' ? givenDeliveryJob() : givenJob()),
            type,
            status,
            attempts,
            lockedAt: status === 'processing' ? new Date('2026-12-21T11:58:59.999Z') : null,
            leaseToken: status === 'processing' ? '00000000-0000-4000-8000-000000000099' : null,
            lastError: 'Private previous error',
        })
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
        fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([
            [{ where: givenJobSelection(), orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] }],
        ])
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([[givenExhaustedJobUpdate(job)]])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.providers.get.mock.calls).toStrictEqual([])
        expect(fixture.provider.collect.mock.calls).toStrictEqual([])
        expect(fixture.provider.payout.mock.calls).toStrictEqual([])
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.provider.parseNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
    })

    it('returns without processing when the exhausted-job update loses the eligibility race', async () => {
        const fixture = givenProviderWorker()
        const job = givenJob({ type, attempts: attemptLimit })
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
        fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expect(fixture.worker.processNext()).resolves.toBeUndefined()

        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([[givenExhaustedJobUpdate(job)]])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.providers.get.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
    })

    it('preserves failure of the exhausted-job write without processing or scheduling another update', async () => {
        const fixture = givenProviderWorker()
        const error = new Error('Exhausted job write failed')
        const job = givenJob({ type, attempts: attemptLimit + 1 })
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
        fixture.database.outboxJob.updateMany.mockRejectedValueOnce(error)

        await expect(fixture.worker.processNext()).rejects.toBe(error)

        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([[givenExhaustedJobUpdate(job)]])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
        expect(fixture.providers.get.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expect(jest.mocked(deliverPaymentWebhook).mock.calls).toStrictEqual([])
    })
})
