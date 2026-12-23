import { ConflictError, NotFoundError } from '@slide/core'
import { expectAdminError } from '../admin/givenAdmin'
import { givenPrismaError } from '../payments/givenPaymentRepository'
import { givenDeliveryJob, givenJob, givenPayment, workerTime } from './givenPaymentWorker'
import {
    expectNoRecoveryWrites,
    givenRecoverablePayment,
    givenRecoveryJobRecord,
    givenRecoveryQueueData,
    givenRecoveryRepository,
} from './givenRecovery'

jest.mock('../../../src/database', () => ({ Database: class {} }))

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

describe('RecoveryRepository dead jobs', () => {
    it.each([undefined, { id: givenJob().id, createdAt: workerTime.toISOString() }])(
        'lists only sanitized dead-job summaries after cursor %p',
        async (cursor) => {
            const fixture = givenRecoveryRepository()
            const job = givenDeliveryJob({ status: 'dead', attempts: 3, lastError: 'Authorization: private-value' })
            fixture.database.outboxJob.findMany.mockResolvedValueOnce([job])

            await expect(fixture.repository.list(11, cursor)).resolves.toStrictEqual([givenRecoveryJobRecord(job)])

            expect(fixture.database.outboxJob.findMany.mock.calls).toStrictEqual([
                [
                    {
                        where: {
                            status: 'dead',
                            ...(cursor && {
                                OR: [
                                    { createdAt: { lt: workerTime } },
                                    { createdAt: workerTime, id: { lt: cursor.id } },
                                ],
                            }),
                        },
                        select: {
                            id: true,
                            paymentId: true,
                            type: true,
                            status: true,
                            attempts: true,
                            availableAt: true,
                            createdAt: true,
                            lastError: true,
                        },
                        take: 11,
                        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    },
                ],
            ])
            expectNoRecoveryWrites(fixture)
        },
    )

    it('propagates a failed listing without returning an empty list', async () => {
        const fixture = givenRecoveryRepository()
        const error = new Error('Read failed')
        fixture.database.outboxJob.findMany.mockRejectedValueOnce(error)

        await expect(fixture.repository.list(11)).rejects.toBe(error)

        expectNoRecoveryWrites(fixture)
    })
})

describe('RecoveryRepository payment reconciliation', () => {
    it.each(['dead', 'completed'] as const)('requeues a submitted unresolved payment with a %s job', async (status) => {
        const job = givenJob({ status, attempts: 10, lastError: 'Private provider response' })
        const fixture = givenRecoverablePayment(job)
        fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })

        await expect(fixture.repository.reconcilePayment(job.paymentId)).resolves.toStrictEqual(
            givenRecoveryJobRecord({ ...job, ...givenRecoveryQueueData(), status: 'queued' }),
        )

        expect(fixture.transaction.payment.findUnique.mock.calls).toStrictEqual([[{ where: { id: job.paymentId } }]])
        expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([
            [{ where: { paymentId_type: { paymentId: job.paymentId, type: 'submitPayment' } } }],
        ])
        expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([
            [
                {
                    where: {
                        id: job.id,
                        type: 'submitPayment',
                        status,
                        attempts: job.attempts,
                        availableAt: job.availableAt,
                        lockedAt: null,
                        leaseToken: null,
                    },
                    data: givenRecoveryQueueData(),
                },
            ],
        ])
        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
        expect(fixture.database.$transaction.mock.calls[0][1]).toStrictEqual({ isolationLevel: 'Serializable' })
    })

    it('creates a missing status enquiry job without changing the payment', async () => {
        const fixture = givenRecoverablePayment(null)
        const job = givenJob()
        fixture.transaction.outboxJob.create.mockResolvedValueOnce(job)

        await expect(fixture.repository.reconcilePayment(job.paymentId)).resolves.toStrictEqual(
            givenRecoveryJobRecord(job),
        )

        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([
            [{ data: { paymentId: job.paymentId, type: 'submitPayment', availableAt: workerTime } }],
        ])
        expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([])
    })

    it.each(['queued', 'processing'] as const)(
        'returns an existing %s job without resetting its lease or attempts',
        async (status) => {
            const job = givenJob({
                status,
                attempts: 7,
                lockedAt: workerTime,
                leaseToken: '00000000-0000-4000-8000-000000000099',
            })
            const fixture = givenRecoverablePayment(job)

            await expect(fixture.repository.reconcilePayment(job.paymentId)).resolves.toStrictEqual(
                givenRecoveryJobRecord(job),
            )

            expectNoRecoveryWrites(fixture)
        },
    )

    it.each([
        { status: 'created', submissionAttempted: false },
        { status: 'pending', submissionAttempted: false },
        { status: 'unknown', submissionAttempted: false },
        { status: 'successful', submissionAttempted: true },
        { status: 'failed', submissionAttempted: true },
    ] as const)('rejects payment $status with submitted=$submissionAttempted', async (changes) => {
        const fixture = givenRecoveryRepository()
        const payment = givenPayment(changes)
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)

        await expectAdminError(
            fixture.repository.reconcilePayment(payment.id),
            new ConflictError('Only submitted unresolved payments can be reconciled'),
        )

        expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([])
        expectNoRecoveryWrites(fixture)
    })

    it('rejects a missing payment before reading its jobs', async () => {
        const fixture = givenRecoveryRepository()
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(null)

        await expectAdminError(fixture.repository.reconcilePayment(givenPayment().id), new NotFoundError())

        expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([])
        expectNoRecoveryWrites(fixture)
    })

    it('does not report a job queued when its atomic recovery loses the race', async () => {
        const fixture = givenRecoverablePayment()
        fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expectAdminError(fixture.repository.reconcilePayment(fixture.payment.id), new ConflictError())

        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })

    it.each(['P2034', 'P2002'])(
        'retries a %s transaction conflict and returns the concurrently queued job',
        async (code) => {
            const fixture = givenRecoverablePayment(givenJob({ status: 'queued', attempts: 2 }))
            fixture.database.$transaction.mockRejectedValueOnce(givenPrismaError(code))

            await expect(fixture.repository.reconcilePayment(fixture.payment.id)).resolves.toStrictEqual(
                givenRecoveryJobRecord(givenJob({ attempts: 2 })),
            )

            expect(fixture.database.$transaction).toHaveBeenCalledTimes(2)
            expectNoRecoveryWrites(fixture)
        },
    )

    it('bounds transaction-conflict retries without changing the payment', async () => {
        const fixture = givenRecoveryRepository()
        fixture.database.$transaction
            .mockRejectedValueOnce(givenPrismaError('P2034'))
            .mockRejectedValueOnce(givenPrismaError('P2034'))
            .mockRejectedValueOnce(givenPrismaError('P2034'))

        await expectAdminError(fixture.repository.reconcilePayment(givenPayment().id), new ConflictError())

        expect(fixture.database.$transaction).toHaveBeenCalledTimes(3)
        expectNoRecoveryWrites(fixture)
    })
})

describe('RecoveryRepository safe submission retries', () => {
    it.each(['dead', 'completed'] as const)(
        'requeues an unsubmitted unresolved payment with a %s job',
        async (status) => {
            const fixture = givenRecoveryRepository()
            const payment = givenPayment({ status: 'unknown', submissionAttempted: false })
            const job = givenJob({ status, attempts: 10 })
            fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
            fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(job)
            fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })

            await expect(fixture.repository.retryPaymentSubmission(payment.id)).resolves.toStrictEqual(
                givenRecoveryJobRecord({ ...job, ...givenRecoveryQueueData(), status: 'queued' }),
            )

            expect(fixture.transaction.payment.findUnique.mock.calls).toStrictEqual([[{ where: { id: payment.id } }]])
            expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([
                [{ where: { paymentId_type: { paymentId: payment.id, type: 'submitPayment' } } }],
            ])
            expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([
                [
                    {
                        where: {
                            id: job.id,
                            type: 'submitPayment',
                            status,
                            attempts: job.attempts,
                            availableAt: job.availableAt,
                            lockedAt: null,
                            leaseToken: null,
                        },
                        data: givenRecoveryQueueData(),
                    },
                ],
            ])
            expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { status: 'created', submissionAttempted: true },
        { status: 'pending', submissionAttempted: true },
        { status: 'unknown', submissionAttempted: true },
        { status: 'successful', submissionAttempted: false },
        { status: 'failed', submissionAttempted: false },
    ] as const)(
        'rejects payment $status with submissionAttempted=$submissionAttempted before reading jobs',
        async (changes) => {
            const fixture = givenRecoveryRepository()
            const payment = givenPayment(changes)
            fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)

            await expectAdminError(
                fixture.repository.retryPaymentSubmission(payment.id),
                new ConflictError('Only unsubmitted unresolved payments can retry submission'),
            )

            expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([])
            expectNoRecoveryWrites(fixture)
        },
    )

    it.each(['queued', 'processing'] as const)(
        'preserves an existing unsubmitted %s job and its lease',
        async (status) => {
            const fixture = givenRecoveryRepository()
            const payment = givenPayment({ submissionAttempted: false })
            const job = givenJob({
                status,
                attempts: 7,
                lockedAt: workerTime,
                leaseToken: '00000000-0000-4000-8000-000000000099',
            })
            fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
            fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(job)

            await expect(fixture.repository.retryPaymentSubmission(payment.id)).resolves.toStrictEqual(
                givenRecoveryJobRecord(job),
            )

            expectNoRecoveryWrites(fixture)
        },
    )

    it('rejects a missing payment without creating submission work', async () => {
        const fixture = givenRecoveryRepository()
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(null)

        await expectAdminError(fixture.repository.retryPaymentSubmission(givenPayment().id), new NotFoundError())

        expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([])
        expectNoRecoveryWrites(fixture)
    })

    it('rejects a lost atomic retry claim without creating another job', async () => {
        const fixture = givenRecoveryRepository()
        const payment = givenPayment({ submissionAttempted: false })
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(givenJob({ status: 'dead' }))
        fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expectAdminError(fixture.repository.retryPaymentSubmission(payment.id), new ConflictError())

        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })
})

describe('RecoveryRepository webhook retries', () => {
    it.each(['successful', 'failed'] as const)(
        'restarts three attempts for a %s event with the same event identifier and snapshot',
        async (status) => {
            const fixture = givenRecoveryRepository()
            const job = givenDeliveryJob({ status: 'dead', attempts: 3, lastError: 'Webhook delivery failed' })
            fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce({
                ...job,
                payment: givenPayment({ status }),
            })
            fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })

            await expect(fixture.repository.retryWebhookDelivery(job.id)).resolves.toStrictEqual(
                givenRecoveryJobRecord({ ...job, ...givenRecoveryQueueData(), status: 'queued' }),
            )

            expect(fixture.transaction.outboxJob.findUnique.mock.calls).toStrictEqual([
                [{ where: { id: job.id }, include: { payment: true } }],
            ])
            expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([
                [
                    {
                        where: { id: job.id, type: 'deliverWebhook', status: 'dead', lockedAt: null, leaseToken: null },
                        data: givenRecoveryQueueData(),
                    },
                ],
            ])
            expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
            expect(fixture.transaction.payment.findUnique.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { type: 'submitPayment' },
        { status: 'queued' },
        { status: 'processing' },
        { status: 'completed' },
        { lockedAt: workerTime },
        { leaseToken: '00000000-0000-4000-8000-000000000099' },
        { payment: givenPayment({ status: 'pending' }) },
    ])('rejects an invalid delivery retry %p', async (changes) => {
        const fixture = givenRecoveryRepository()
        const job = {
            ...givenDeliveryJob({ status: 'dead', attempts: 3 }),
            payment: givenPayment({ status: 'successful' }),
            ...changes,
        }
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(job)

        await expectAdminError(
            fixture.repository.retryWebhookDelivery(job.id),
            new ConflictError('Only dead webhook deliveries can be retried'),
        )

        expectNoRecoveryWrites(fixture)
    })

    it('rejects a missing webhook job without creating another event', async () => {
        const fixture = givenRecoveryRepository()
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(null)

        await expectAdminError(fixture.repository.retryWebhookDelivery(givenJob().id), new NotFoundError())

        expectNoRecoveryWrites(fixture)
    })

    it('rejects a webhook retry that loses its atomic dead-job claim', async () => {
        const fixture = givenRecoveryRepository()
        const job = givenDeliveryJob({ status: 'dead' })
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce({
            ...job,
            payment: givenPayment({ status: 'successful' }),
        })
        fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 0 })

        await expectAdminError(fixture.repository.retryWebhookDelivery(job.id), new ConflictError())

        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })
})
