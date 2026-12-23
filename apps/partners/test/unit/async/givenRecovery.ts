import type { OutboxJob } from '@prisma/client'
import { RecoveryRepository } from '../../../src/async/recoveryRepository'
import type { Database } from '../../../src/database'
import { givenJob, givenPayment, workerTime } from './givenPaymentWorker'

export function givenRecoveryRepository() {
    const transaction = {
        payment: { findUnique: jest.fn() },
        outboxJob: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    }
    const database = {
        payment: { findMany: jest.fn() },
        outboxJob: { findMany: jest.fn() },
        $transaction: jest.fn(async (operation: (client: typeof transaction) => Promise<unknown>, _options?: unknown) =>
            operation(transaction),
        ),
    }
    const repository = new RecoveryRepository(database as unknown as Database)
    return { repository, transaction, database }
}

export function givenRecoveryJobRecord(job = givenJob()) {
    return {
        id: job.id,
        paymentId: job.paymentId,
        type: job.type,
        status: job.status,
        attempts: job.attempts,
        availableAt: job.availableAt,
        createdAt: job.createdAt,
        lastError: job.lastError
            ? job.type === 'submitPayment'
                ? 'Payment submission requires attention'
                : 'Webhook delivery failed'
            : null,
    }
}

export function givenRecoverablePayment(job: OutboxJob | null = givenJob({ status: 'dead', attempts: 10 })) {
    const fixture = givenRecoveryRepository()
    const payment = givenPayment({ submissionAttempted: true, status: 'unknown' })
    fixture.transaction.payment.findUnique.mockResolvedValueOnce(payment)
    fixture.transaction.outboxJob.findUnique.mockResolvedValueOnce(job)
    return { ...fixture, payment, job }
}

export function givenRecoveryQueueData() {
    return { status: 'queued', attempts: 0, availableAt: workerTime, lastError: null }
}

export function expectNoRecoveryWrites(fixture: ReturnType<typeof givenRecoveryRepository>) {
    expect(fixture.transaction.outboxJob.updateMany.mock.calls).toStrictEqual([])
    expect(fixture.transaction.outboxJob.create.mock.calls).toStrictEqual([])
}
