import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import type { OutboxJob } from '@prisma/client'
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
            return
        }
        this.timer = setInterval(() => {
            if (this.current) {
                return
            }
            this.current = this.processNext()
                .catch(() => logger.error('Payment worker operation failed'))
                .finally(() => {
                    this.current = undefined
                })
        }, 1000)
        this.timer.unref()
    }

    async onModuleDestroy() {
        if (this.timer) {
            clearInterval(this.timer)
        }
        await this.current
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
            return
        }
        const failureMessage =
            job.type === 'submitPayment' ? 'Payment submission requires attention' : 'Webhook delivery failed'
        if (job.attempts >= 10) {
            await this.database.outboxJob.updateMany({
                where: { id: job.id, ...where, attempts: { gte: 10 } },
                data: { status: 'dead', lockedAt: null, leaseToken: null, lastError: failureMessage },
            })
            return
        }
        const leaseToken = randomUUID()
        const claimed = await this.database.outboxJob.updateMany({
            where: { id: job.id, ...where, attempts: { lt: 10 } },
            data: { status: 'processing', lockedAt: now, leaseToken, attempts: { increment: 1 } },
        })
        if (claimed.count !== 1) {
            return
        }
        try {
            if (job.type === 'submitPayment') {
                const completed = await this.submitPayment(job)
                if (!completed) {
                    throw new Error('Payment remains pending')
                }
            } else {
                if (!job.destination || !job.secretEncrypted || !job.payload) {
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
                    throw new Error('Webhook configuration changed')
                }
                const payload = PaymentWebhookSchema.parse(job.payload)
                await deliverPaymentWebhook({
                    eventId: job.id,
                    url: job.destination,
                    secretEncrypted: job.secretEncrypted,
                    payload,
                })
            }
            await this.database.outboxJob.updateMany({
                where: { id: job.id, status: 'processing', leaseToken },
                data: { status: 'completed', lockedAt: null, leaseToken: null, lastError: null },
            })
        } catch {
            const attempts = job.attempts + 1
            await this.database.outboxJob.updateMany({
                where: { id: job.id, status: 'processing', leaseToken },
                data: {
                    status: attempts >= 10 ? 'dead' : 'queued',
                    availableAt: new Date(Date.now() + Math.min(1000 * 2 ** attempts, 300000)),
                    lockedAt: null,
                    leaseToken: null,
                    lastError: failureMessage,
                },
            })
        }
    }

    private async submitPayment(job: OutboxJob) {
        const payment = await this.database.payment.findUnique({
            where: { id: job.paymentId },
            include: { application: true, partner: true },
        })
        if (!payment || payment.status === 'successful' || payment.status === 'failed') {
            return true
        }
        if (!payment.submissionAttempted && (!payment.application.active || !payment.partner.active)) {
            return false
        }
        try {
            const provider = this.providers.get(payment.operator)
            let response: unknown
            if (payment.submissionAttempted) {
                const reference = ProviderResultSchema.shape.reference.parse(payment.providerReference ?? payment.id)
                response = await provider.getStatus(reference)
            } else {
                const request = ProviderRequestSchema.parse({
                    paymentId: payment.id,
                    amount: Number(payment.amount),
                    currency: payment.currency,
                    reference: payment.reference,
                    phoneNumber: payment.phoneNumber,
                    operator: payment.operator,
                })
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
                    throw new Error('Submission was already claimed')
                }
                response =
                    payment.type === 'collection' ? await provider.collect(request) : await provider.payout(request)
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
            await this.payments.applyProviderNotification(notification)
            return result.status === 'successful' || result.status === 'failed'
        } catch (error) {
            await this.payments.markUnknown(payment.id)
            throw error
        }
    }
}
