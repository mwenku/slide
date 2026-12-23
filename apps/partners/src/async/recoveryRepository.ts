import { Injectable } from '@nestjs/common'
import type { OutboxJob } from '@prisma/client'
import { Prisma } from '@prisma/client'
import type { PartnerCursor } from '@slide/core'
import { ConflictError, NotFoundError } from '@slide/core'
import { Database } from '../database'

const recoveryJobSelection = {
    id: true,
    paymentId: true,
    type: true,
    status: true,
    attempts: true,
    availableAt: true,
    createdAt: true,
    lastError: true,
} as const

type RecoveryJobRecord = Pick<OutboxJob, keyof typeof recoveryJobSelection>

function recoveryJobRecord(job: RecoveryJobRecord): RecoveryJobRecord {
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

@Injectable()
export class RecoveryRepository {
    constructor(private readonly database: Database) {}

    async list(limit: number, cursor?: PartnerCursor) {
        const jobs = await this.database.outboxJob.findMany({
            where: {
                status: 'dead',
                ...(cursor && {
                    OR: [
                        { createdAt: { lt: new Date(cursor.createdAt) } },
                        { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
                    ],
                }),
            },
            select: recoveryJobSelection,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
        return jobs.map(recoveryJobRecord)
    }

    async reconcilePayment(paymentId: string, now = new Date(), automatic = false) {
        return this.recoverPayment(paymentId, now, automatic, true)
    }

    async retryPaymentSubmission(paymentId: string) {
        return this.recoverPayment(paymentId, new Date(), false, false)
    }

    private async recoverPayment(paymentId: string, now: Date, automatic: boolean, submitted: boolean) {
        return this.recover(async (transaction) => {
            const payment = await transaction.payment.findUnique({ where: { id: paymentId } })
            if (!payment) {
                throw new NotFoundError()
            }
            if (
                payment.submissionAttempted !== submitted ||
                payment.status === 'successful' ||
                payment.status === 'failed'
            ) {
                throw new ConflictError(
                    submitted
                        ? 'Only submitted unresolved payments can be reconciled'
                        : 'Only unsubmitted unresolved payments can retry submission',
                )
            }

            const job = await transaction.outboxJob.findUnique({
                where: { paymentId_type: { paymentId, type: 'submitPayment' } },
            })
            if (job?.status === 'queued' || job?.status === 'processing') {
                return recoveryJobRecord(job)
            }
            if (
                automatic &&
                (payment.updatedAt.getTime() > now.getTime() - 300000 ||
                    (job && job.availableAt.getTime() > now.getTime() - 300000))
            ) {
                throw new ConflictError('Payment reconciliation cooldown is active')
            }
            if (!job) {
                const created = await transaction.outboxJob.create({
                    data: { paymentId, type: 'submitPayment', availableAt: now },
                })
                return recoveryJobRecord(created)
            }

            const data = { status: 'queued' as const, attempts: 0, availableAt: now, lastError: null }
            const queued = await transaction.outboxJob.updateMany({
                where: {
                    id: job.id,
                    type: 'submitPayment',
                    status: job.status,
                    attempts: job.attempts,
                    availableAt: job.availableAt,
                    lockedAt: null,
                    leaseToken: null,
                },
                data,
            })
            if (queued.count !== 1) {
                throw new ConflictError()
            }
            return recoveryJobRecord({ ...job, ...data })
        })
    }

    async retryWebhookDelivery(jobId: string) {
        return this.recover(async (transaction) => {
            const job = await transaction.outboxJob.findUnique({
                where: { id: jobId },
                include: { payment: true },
            })
            if (!job) {
                throw new NotFoundError()
            }
            if (
                job.type !== 'deliverWebhook' ||
                job.status !== 'dead' ||
                job.lockedAt ||
                job.leaseToken ||
                (job.payment.status !== 'successful' && job.payment.status !== 'failed')
            ) {
                throw new ConflictError('Only dead webhook deliveries can be retried')
            }

            const data = { status: 'queued' as const, attempts: 0, availableAt: new Date(), lastError: null }
            const queued = await transaction.outboxJob.updateMany({
                where: { id: job.id, type: 'deliverWebhook', status: 'dead', lockedAt: null, leaseToken: null },
                data,
            })
            if (queued.count !== 1) {
                throw new ConflictError()
            }
            return recoveryJobRecord({ ...job, ...data })
        })
    }

    async scanReconciliation(now = new Date()) {
        const cooldown = new Date(now.getTime() - 300000)
        const payments = await this.database.payment.findMany({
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
        })
        for (const payment of payments) {
            try {
                await this.reconcilePayment(payment.id, now, true)
            } catch (error) {
                if (!(error instanceof NotFoundError) && !(error instanceof ConflictError)) {
                    throw error
                }
            }
        }
    }

    private async recover<Result>(
        operation: (transaction: Prisma.TransactionClient) => Promise<Result>,
    ): Promise<Result> {
        for (let attempt = 0; ; attempt++) {
            try {
                return await this.database.$transaction(operation, { isolationLevel: 'Serializable' })
            } catch (error) {
                const concurrentChange =
                    error instanceof Prisma.PrismaClientKnownRequestError &&
                    (error.code === 'P2034' || error.code === 'P2002')
                if (!concurrentChange) {
                    throw error
                }
                if (attempt >= 2) {
                    throw new ConflictError()
                }
            }
        }
    }
}
