import { ConflictError } from '@slide/core'
import { expectAdminError } from '../admin/givenAdmin'
import { givenJob, givenPayment, workerTime } from './givenPaymentWorker'
import { expectNoRecoveryWrites, givenRecoveryQueueData, givenRecoveryRepository } from './givenRecovery'

jest.mock('../../../src/database', () => ({ Database: class {} }))

const cooldown = new Date(workerTime.getTime() - 300000)

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

describe('RecoveryRepository periodic reconciliation', () => {
    it('bounds the scan to 100 cooled submitted unresolved payments with missing or inactive jobs', async () => {
        const fixture = givenRecoveryRepository()
        const payment = givenPayment({ status: 'unknown', submissionAttempted: true, updatedAt: cooldown })
        const job = givenJob({ status: 'dead', attempts: 10, availableAt: cooldown })
        fixture.database.payment.findMany.mockResolvedValueOnce([{ id: payment.id }])
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(job)
        fixture.transaction.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })

        await expect(fixture.repository.scanReconciliation()).resolves.toBeUndefined()

        expect(fixture.database.payment.findMany.mock.calls).toStrictEqual([
            [
                {
                    where: {
                        submissionAttempted: true,
                        status: { in: ['created', 'pending', 'unknown'] },
                        updatedAt: { lte: cooldown },
                        OR: [
                            { jobs: { none: { type: 'submitPayment' } } },
                            {
                                jobs: {
                                    some: {
                                        type: 'submitPayment',
                                        status: { in: ['completed', 'dead'] },
                                        availableAt: { lte: cooldown },
                                        lockedAt: null,
                                        leaseToken: null,
                                    },
                                },
                            },
                        ],
                    },
                    select: { id: true },
                    take: 100,
                    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
                },
            ],
        ])
        expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([
            [
                {
                    where: {
                        id: job.id,
                        type: 'submitPayment',
                        status: 'dead',
                        attempts: 10,
                        availableAt: cooldown,
                        lockedAt: null,
                        leaseToken: null,
                    },
                    data: givenRecoveryQueueData(),
                },
            ],
        ])
        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
    })

    it('does no recovery work when the bounded scan finds no eligible payments', async () => {
        const fixture = givenRecoveryRepository()
        fixture.database.payment.findMany.mockResolvedValueOnce([])

        await fixture.repository.scanReconciliation()

        expect(fixture.database.$transaction.mock.calls).toStrictEqual([])
        expectNoRecoveryWrites(fixture)
    })

    it.each([
        { updatedAt: workerTime, availableAt: cooldown },
        { updatedAt: cooldown, availableAt: workerTime },
    ])('rechecks the cooldown atomically for %p', async ({ updatedAt, availableAt }) => {
        const fixture = givenRecoveryRepository()
        const payment = givenPayment({ status: 'pending', submissionAttempted: true, updatedAt })
        fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(givenJob({ status: 'dead', availableAt }))

        await expectAdminError(
            fixture.repository.reconcilePayment(payment.id, workerTime, true),
            new ConflictError('Payment reconciliation cooldown is active'),
        )

        expectNoRecoveryWrites(fixture)
    })

    it('continues after one candidate becomes terminal while leaving the payment untouched', async () => {
        const fixture = givenRecoveryRepository()
        const payment = givenPayment({
            id: '00000000-0000-4000-8000-000000000099',
            submissionAttempted: true,
            updatedAt: cooldown,
        })
        const job = givenJob({ paymentId: payment.id })
        fixture.database.payment.findMany.mockResolvedValueOnce([{ id: givenPayment().id }, { id: payment.id }])
        fixture.transaction.payment.findUnique
            .mockResolvedValueOnce(givenPayment({ status: 'successful', submissionAttempted: true }))
            .mockResolvedValueOnce(payment)
        fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(null)
        fixture.transaction.outboxJob.create.mockResolvedValueOnce(job)

        await fixture.repository.scanReconciliation()

        expect(fixture.transaction.payment.findUnique.mock.calls).toStrictEqual([
            [{ where: { id: givenPayment().id } }],
            [{ where: { id: payment.id } }],
        ])
        expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([
            [{ data: { paymentId: payment.id, type: 'submitPayment', availableAt: workerTime } }],
        ])
        expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([])
    })

    it('preserves database failures so the scheduler can retry on a later scan', async () => {
        const fixture = givenRecoveryRepository()
        const error = new Error('Unavailable')
        fixture.database.payment.findMany.mockRejectedValueOnce(error)

        await expect(fixture.repository.scanReconciliation()).rejects.toBe(error)

        expect(fixture.database.$transaction.mock.calls).toStrictEqual([])
        expectNoRecoveryWrites(fixture)
    })
})
