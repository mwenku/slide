import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import type { OutboxJob } from '@prisma/client'
import { Prisma } from '@prisma/client'
import {
    PaymentWebhookSchema,
    ProviderNotificationSchema,
    ProviderRequestSchema,
    ProviderResultSchema,
    validateInput,
} from '@slide/core'
import { randomUUID } from 'node:crypto'
import { PaymentProviders } from '../clients/paymentProviders'
import { deliverPaymentWebhook } from '../clients/webhookClient'
import { Database } from '../database'
import { logger } from '../logger'
import { PrismaPaymentRepository } from '../repositories/paymentRepository'

@Injectable()
export class PaymentWorker implements OnModuleInit, OnModuleDestroy {
    private timer?: ReturnType<typeof setInterval>
    private current?: Promise<void>

    constructor(
        private readonly database: Database,
        private readonly payments: PrismaPaymentRepository,
        private readonly providers: PaymentProviders,
    ) {}

    onModuleInit() {
        if (process.env.WORKER_ENABLED === 'false') {
            logger.log({ message: 'Payment worker is disabled' })
            return
        }

        logger.log({ message: 'Starting payment worker' })
        this.timer = setInterval(() => {
            if (this.current) {
                logger.debug({ message: 'Skipping payment worker tick while an operation is running' })
                return
            }

            this.current = this.processNext()
                .catch((error) => {
                    const errorCode =
                        error instanceof Prisma.PrismaClientKnownRequestError
                            ? error.code
                            : error instanceof Prisma.PrismaClientInitializationError
                              ? error.errorCode
                              : undefined
                    logger.error(
                        errorCode?.length === 5 && /^P\d{4}$/.test(errorCode)
                            ? { message: 'Payment worker operation failed', errorCode }
                            : 'Payment worker operation failed',
                    )
                })
                .finally(() => {
                    this.current = undefined
                })
        }, 1000)
        this.timer.unref()
    }

    async onModuleDestroy() {
        logger.log({ message: 'Stopping payment worker and waiting for its current operation' })
        if (this.timer) {
            clearInterval(this.timer)
        }
        await this.current
        logger.log({ message: 'Payment worker stopped' })
    }

    async processNext() {
        const now = new Date()
        const expired = new Date(now.getTime() - 60000)

        const where = {
            availableAt: { lte: now },
            OR: [{ status: 'queued' as const }, { status: 'processing' as const, lockedAt: { lt: expired } }],
        }

        const job = await this.database.outboxJob.findFirst({ where, orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] })

        if (!job) {
            logger.debug({ message: 'No payment worker job is available' })
            return
        }

        const failureMessage =
            job.type === 'submitPayment' ? 'Payment submission requires attention' : 'Webhook delivery failed'
        const attemptLimit = job.type === 'deliverWebhook' ? 3 : 10

        if (job.attempts >= attemptLimit) {
            logger.warn({ message: 'Marking exhausted payment job as dead', jobId: job.id, jobType: job.type })
            await this.database.outboxJob.updateMany({
                where: { id: job.id, ...where, attempts: { gte: attemptLimit } },
                data: { status: 'dead', lockedAt: null, leaseToken: null, lastError: failureMessage },
            })
            return
        }

        const leaseToken = randomUUID()
        logger.log({
            message: 'Claiming payment worker job',
            jobId: job.id,
            jobType: job.type,
            attempts: job.attempts + 1,
        })

        const claimed = await this.database.outboxJob.updateMany({
            where: { id: job.id, ...where, attempts: { lt: attemptLimit } },
            data: { status: 'processing', lockedAt: now, leaseToken, attempts: { increment: 1 } },
        })

        if (claimed.count !== 1) {
            logger.debug({ message: 'Skipping payment job claimed by another worker', jobId: job.id })
            return
        }

        try {
            if (job.type === 'submitPayment') {
                logger.log({ message: 'Processing payment submission job', jobId: job.id, paymentId: job.paymentId })
                const retryAfter = await this.submitPayment(job)
                if (retryAfter !== true) {
                    logger.log({ message: 'Payment job remains incomplete', jobId: job.id, paymentId: job.paymentId })
                    await this.database.outboxJob.updateMany({
                        where: { id: job.id, status: 'processing', leaseToken },
                        data: {
                            status: 'queued',
                            attempts: job.attempts,
                            availableAt: new Date(Date.now() + retryAfter),
                            lockedAt: null,
                            leaseToken: null,
                            lastError: null,
                        },
                    })
                    return
                }
            } else {
                if (!job.destination || !job.secretEncrypted || !job.payload) {
                    logger.warn({ message: 'Rejecting incomplete webhook delivery job', jobId: job.id })
                    throw new Error('Invalid delivery job')
                }

                const payment = await this.database.payment.findUnique({
                    where: { id: job.paymentId },
                    include: { application: true, partner: true },
                })
                const destination =
                    payment?.type === 'collection'
                        ? payment.application.collectionWebhookUrl
                        : payment?.application.payoutWebhookUrl
                if (
                    !payment ||
                    !payment.application.active ||
                    !payment.partner.active ||
                    destination !== job.destination ||
                    payment.application.webhookSecretEncrypted !== job.secretEncrypted
                ) {
                    logger.warn({
                        message: 'Rejecting webhook delivery after configuration changed',
                        jobId: job.id,
                        paymentId: job.paymentId,
                    })
                    throw new Error('Webhook configuration changed')
                }
                const payload = PaymentWebhookSchema.parse(job.payload)
                logger.log({ message: 'Delivering payment webhook job', jobId: job.id, paymentId: job.paymentId })
                await deliverPaymentWebhook({
                    eventId: job.id,
                    url: job.destination,
                    secretEncrypted: job.secretEncrypted,
                    payload,
                })
            }

            logger.log({ message: 'Completing payment worker job', jobId: job.id, jobType: job.type })
            await this.database.outboxJob.updateMany({
                where: { id: job.id, status: 'processing', leaseToken },
                data: { status: 'completed', lockedAt: null, leaseToken: null, lastError: null },
            })
        } catch {
            const attempts = job.attempts + 1

            logger.warn({
                message:
                    attempts >= attemptLimit ? 'Payment job exhausted its retry limit' : 'Scheduling payment job retry',
                jobId: job.id,
                jobType: job.type,
                attempts,
            })

            await this.database.outboxJob.updateMany({
                where: { id: job.id, status: 'processing', leaseToken },
                data: {
                    status: attempts >= attemptLimit ? 'dead' : 'queued',
                    availableAt: new Date(Date.now() + Math.min(1000 * 2 ** attempts, 300000)),
                    lockedAt: null,
                    leaseToken: null,
                    lastError: failureMessage,
                },
            })
        }
    }

    private async submitPayment(job: OutboxJob): Promise<number | true> {
        const payment = await this.database.payment.findUnique({
            where: { id: job.paymentId },
            include: { application: true, partner: true },
        })

        if (!payment || payment.status === 'successful' || payment.status === 'failed') {
            logger.log({
                message: 'Skipping missing or final payment submission',
                paymentId: job.paymentId,
                reason: payment ? 'finalStatus' : 'missingPayment',
            })
            return true
        }

        if (!payment.submissionAttempted && (!payment.application.active || !payment.partner.active)) {
            logger.warn({
                message: 'Deferring unsubmitted payment for an inactive partner or application',
                paymentId: payment.id,
            })
            return 30000
        }

        try {
            const provider = this.providers.get(payment.operator, payment.type)
            if (provider.sandbox !== payment.sandbox) {
                throw new Error('Payment provider environment changed')
            }
            let response: unknown

            if (payment.submissionAttempted) {
                logger.log({
                    message: 'Checking previously submitted payment status',
                    paymentId: payment.id,
                    operator: payment.operator,
                    paymentType: payment.type,
                })
                const reference = ProviderResultSchema.shape.reference.parse(payment.providerReference ?? payment.id)
                response = await provider.getStatus(reference, payment.type)
            } else {
                const request = ProviderRequestSchema.parse({
                    paymentId: payment.id,
                    amount: Number(payment.amount),
                    currency: payment.currency,
                    reference: payment.reference,
                    phoneNumber: payment.phoneNumber,
                    operator: payment.operator,
                })
                const submit = await provider.prepareSubmission?.(request, payment.type)
                const marked = await this.database.payment.updateMany({
                    where: {
                        id: payment.id,
                        submissionAttempted: false,
                        status: { in: ['created', 'unknown'] },
                        application: { active: true },
                        partner: { active: true },
                    },
                    data: { submissionAttempted: true },
                })
                if (marked.count !== 1) {
                    logger.warn({
                        message: 'Skipping payment submission claimed by another worker',
                        paymentId: payment.id,
                    })
                    throw new Error('Submission was already claimed')
                }
                logger.log({
                    message: 'Submitting payment to provider',
                    paymentId: payment.id,
                    operator: payment.operator,
                    paymentType: payment.type,
                })
                response = submit
                    ? await submit()
                    : payment.type === 'collection'
                      ? await provider.collect(request)
                      : await provider.payout(request)
            }

            const result = ProviderResultSchema.parse(response)
            const notification = validateInput(ProviderNotificationSchema, {
                paymentId: payment.id,
                operator: payment.operator,
                amount: Number(payment.amount),
                currency: payment.currency,
                reference: result.reference,
                status: result.status,
            })

            logger.log({ message: 'Applying provider payment result', paymentId: payment.id, status: result.status })
            await this.payments.applyProviderNotification(notification)
            if (result.status === 'successful' || result.status === 'failed') {
                return true
            }
            return provider.pollIntervalMs ?? 30000
        } catch (error) {
            logger.warn({
                message: 'Marking payment status unknown after a provider operation failed',
                paymentId: payment.id,
            })
            await this.payments.markUnknown(payment.id)
            throw error
        }
    }
}
