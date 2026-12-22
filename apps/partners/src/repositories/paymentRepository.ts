import { Injectable } from '@nestjs/common'
import type { Payment, Transaction } from '@prisma/client'
import { Prisma } from '@prisma/client'
import type {
    ApplicationContext,
    PartnerCursor,
    PaymentInput,
    PaymentRecord,
    PaymentRepository,
    PaymentType,
    ProviderNotification,
} from '@slide/core'
import {
    ApplicationError,
    ConflictError,
    ForbiddenError,
    NotFoundError,
    PaymentWebhookSchema,
    createTransactionRecord,
} from '@slide/core'
import { Database } from '../database'
import { logger } from '../logger'

export function paymentRecord(payment: Payment): PaymentRecord {
    return {
        id: payment.id,
        partnerId: payment.partnerId,
        applicationId: payment.applicationId,
        type: payment.type,
        status: payment.status,
        amount: Number(payment.amount),
        currency: 'ZMW',
        reference: payment.reference,
        phoneNumber: payment.phoneNumber,
        operator: payment.operator,
        providerReference: payment.providerReference,
        sandbox: payment.sandbox,
        createdAt: payment.createdAt,
        updatedAt: payment.updatedAt,
    }
}

function transactionRecord(transaction: Transaction) {
    return { ...transaction, amount: Number(transaction.amount) }
}

function afterCursor(cursor?: PartnerCursor) {
    if (!cursor) {
        return {}
    }
    return {
        OR: [
            { createdAt: { lt: new Date(cursor.createdAt) } },
            { createdAt: new Date(cursor.createdAt), id: { lt: cursor.id } },
        ],
    }
}

@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
    constructor(private readonly database: Database) {}

    async findByIdempotency(applicationId: string, type: PaymentType, key: string) {
        const payment = await this.database.payment.findUnique({
            where: { applicationId_type_idempotencyKey: { applicationId, type, idempotencyKey: key } },
        })
        return payment ? { payment: paymentRecord(payment), requestDigest: payment.requestDigest } : null
    }

    async create(
        context: ApplicationContext,
        type: PaymentType,
        input: PaymentInput,
        key: string,
        requestDigest: string,
        sandbox: boolean,
    ) {
        try {
            return await this.database.$transaction(
                async (transaction) => {
                    const application = await transaction.application.findFirst({
                        where: {
                            id: context.applicationId,
                            partnerId: context.partnerId,
                            active: true,
                            partner: { active: true },
                        },
                    })
                    if (!application) {
                        logger.warn({
                            message: 'Payment creation rejected for unavailable application',
                            partnerId: context.partnerId,
                            applicationId: context.applicationId,
                            type,
                        })
                        throw new ForbiddenError()
                    }
                    if (type === 'payout') {
                        logger.log({
                            message: 'Reserving payout collateral',
                            partnerId: context.partnerId,
                            applicationId: context.applicationId,
                            type,
                        })
                        const reserved = await transaction.partner.updateMany({
                            where: { id: context.partnerId, active: true, collateral: { gte: BigInt(input.amount) } },
                            data: {
                                collateral: { decrement: BigInt(input.amount) },
                                reservedCollateral: { increment: BigInt(input.amount) },
                            },
                        })
                        if (reserved.count !== 1) {
                            logger.warn({
                                message: 'Payout rejected for insufficient collateral',
                                partnerId: context.partnerId,
                                applicationId: context.applicationId,
                                type,
                            })
                            throw new ApplicationError(409, 'Insufficient collateral')
                        }
                        logger.log({
                            message: 'Payout collateral reservation accepted',
                            partnerId: context.partnerId,
                            applicationId: context.applicationId,
                            type,
                        })
                    }
                    logger.log({
                        message: 'Creating payment',
                        partnerId: context.partnerId,
                        applicationId: context.applicationId,
                        type,
                    })
                    const payment = await transaction.payment.create({
                        data: {
                            partnerId: context.partnerId,
                            applicationId: context.applicationId,
                            ...input,
                            type,
                            amount: BigInt(input.amount),
                            idempotencyKey: key,
                            requestDigest,
                            sandbox,
                            collateralReserved: type === 'payout',
                        },
                    })
                    const record = paymentRecord(payment)
                    const immutableRecord = createTransactionRecord(record)
                    await transaction.transaction.create({
                        data: { ...immutableRecord, amount: BigInt(immutableRecord.amount) },
                    })
                    logger.log({ message: 'Enqueuing payment submission', paymentId: payment.id, type })
                    await transaction.outboxJob.create({ data: { paymentId: payment.id, type: 'submitPayment' } })
                    await transaction.auditLog.create({
                        data: {
                            applicationId: context.applicationId,
                            paymentId: payment.id,
                            action: `${type}.created`,
                        },
                    })
                    return record
                },
                { isolationLevel: 'Serializable' },
            )
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                const existing = await this.findByIdempotency(context.applicationId, type, key)
                if (existing && existing.requestDigest === requestDigest) {
                    logger.log({
                        message: 'Replaying concurrent payment creation',
                        applicationId: context.applicationId,
                        paymentId: existing.payment.id,
                        type,
                    })
                    return existing.payment
                }
                logger.warn({
                    message: 'Concurrent payment creation rejected for idempotency conflict',
                    applicationId: context.applicationId,
                    type,
                })
                throw new ConflictError('Idempotency key is already used for different payment instructions')
            }
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
                logger.warn({
                    message: 'Payment creation transaction conflicted',
                    applicationId: context.applicationId,
                    type,
                })
                throw new ConflictError()
            }
            throw error
        }
    }

    async get(applicationId: string, type: PaymentType, paymentId: string) {
        const payment = await this.database.payment.findFirst({ where: { id: paymentId, applicationId, type } })
        return payment ? paymentRecord(payment) : null
    }

    async list(applicationId: string, type: PaymentType, limit: number, cursor?: PartnerCursor) {
        const payments = await this.database.payment.findMany({
            where: { applicationId, type, ...afterCursor(cursor) },
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
        return payments.map(paymentRecord)
    }

    async getTransaction(applicationId: string, transactionId: string) {
        const transaction = await this.database.transaction.findFirst({ where: { id: transactionId, applicationId } })
        return transaction ? transactionRecord(transaction) : null
    }

    async listTransactions(applicationId: string, limit: number, cursor?: PartnerCursor) {
        const transactions = await this.database.transaction.findMany({
            where: { applicationId, ...afterCursor(cursor) },
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
        return transactions.map(transactionRecord)
    }

    async markUnknown(paymentId: string) {
        logger.log({ message: 'Marking unresolved payment status unknown', paymentId, status: 'unknown' })
        await this.database.payment.updateMany({
            where: { id: paymentId, status: { in: ['created', 'pending', 'unknown'] } },
            data: { status: 'unknown' },
        })
    }

    async applyProviderNotification(notification: ProviderNotification, expectedType?: PaymentType) {
        try {
            return await this.database.$transaction(
                async (transaction) => {
                    const payment = await transaction.payment.findUnique({
                        where: { id: notification.paymentId },
                        include: { application: true },
                    })
                    if (!payment) {
                        logger.warn({
                            message: 'Provider notification rejected for missing payment',
                            paymentId: notification.paymentId,
                        })
                        throw new NotFoundError()
                    }
                    if (
                        payment.operator !== notification.operator ||
                        (expectedType && payment.type !== expectedType) ||
                        payment.amount !== BigInt(notification.amount) ||
                        payment.currency !== notification.currency ||
                        (payment.providerReference && payment.providerReference !== notification.reference)
                    ) {
                        logger.warn({
                            message: 'Provider notification rejected for mismatched payment instructions',
                            paymentId: payment.id,
                            type: payment.type,
                            status: notification.status,
                        })
                        throw new ConflictError('Provider notification does not match payment')
                    }
                    if (payment.status === 'successful' || payment.status === 'failed') {
                        logger.log({
                            message: 'Ignoring provider notification for terminal payment',
                            paymentId: payment.id,
                            type: payment.type,
                            status: payment.status,
                        })
                        return paymentRecord(payment)
                    }
                    const terminal = notification.status === 'successful' || notification.status === 'failed'
                    if (payment.type === 'collection' && notification.status === 'successful') {
                        logger.log({
                            message: 'Crediting collateral for successful collection',
                            partnerId: payment.partnerId,
                            paymentId: payment.id,
                            type: payment.type,
                            status: notification.status,
                        })
                        await transaction.partner.update({
                            where: { id: payment.partnerId },
                            data: { collateral: { increment: payment.amount } },
                        })
                        logger.log({
                            message: 'Collection collateral credit accepted',
                            partnerId: payment.partnerId,
                            paymentId: payment.id,
                            type: payment.type,
                            status: notification.status,
                        })
                    }
                    if (payment.type === 'payout' && terminal) {
                        if (!payment.collateralReserved) {
                            logger.warn({
                                message: 'Payout settlement rejected without reserved collateral',
                                partnerId: payment.partnerId,
                                paymentId: payment.id,
                                status: notification.status,
                            })
                            throw new ConflictError('Payout collateral is not reserved')
                        }
                        logger.log({
                            message:
                                notification.status === 'failed'
                                    ? 'Releasing payout collateral'
                                    : 'Settling payout collateral',
                            partnerId: payment.partnerId,
                            paymentId: payment.id,
                            status: notification.status,
                        })
                        const settled = await transaction.partner.updateMany({
                            where: { id: payment.partnerId, reservedCollateral: { gte: payment.amount } },
                            data: {
                                reservedCollateral: { decrement: payment.amount },
                                ...(notification.status === 'failed' && { collateral: { increment: payment.amount } }),
                            },
                        })
                        if (settled.count !== 1) {
                            logger.warn({
                                message: 'Payout settlement rejected for collateral reservation mismatch',
                                partnerId: payment.partnerId,
                                paymentId: payment.id,
                                status: notification.status,
                            })
                            throw new ConflictError('Payout collateral does not match the reservation')
                        }
                        logger.log({
                            message: 'Payout collateral settlement accepted',
                            partnerId: payment.partnerId,
                            paymentId: payment.id,
                            status: notification.status,
                        })
                    }
                    logger.log({
                        message: 'Updating payment from provider notification',
                        paymentId: payment.id,
                        type: payment.type,
                        status: notification.status,
                    })
                    const updated = await transaction.payment.update({
                        where: { id: payment.id },
                        data: {
                            status: notification.status,
                            providerReference: notification.reference,
                            collateralReserved: terminal ? false : payment.collateralReserved,
                            collateralApplied: notification.status === 'successful',
                        },
                    })
                    await transaction.auditLog.create({
                        data: {
                            applicationId: payment.applicationId,
                            paymentId: payment.id,
                            action: `${payment.type}.${notification.status}`,
                        },
                    })
                    const destination =
                        payment.type === 'collection'
                            ? payment.application.collectionWebhookUrl
                            : payment.application.payoutWebhookUrl
                    if (terminal && destination && payment.application.webhookSecretEncrypted) {
                        logger.log({
                            message: 'Enqueuing payment webhook delivery',
                            paymentId: payment.id,
                            applicationId: payment.applicationId,
                            type: payment.type,
                            status: notification.status,
                        })
                        await transaction.outboxJob.create({
                            data: {
                                paymentId: payment.id,
                                type: 'deliverWebhook',
                                destination,
                                secretEncrypted: payment.application.webhookSecretEncrypted,
                                payload: PaymentWebhookSchema.parse(
                                    JSON.parse(
                                        JSON.stringify({
                                            type: `${payment.type}.${notification.status}`,
                                            payment: paymentRecord(updated),
                                        }),
                                    ),
                                ),
                            },
                        })
                    } else if (terminal) {
                        logger.log({
                            message: 'Skipping payment webhook without complete configuration',
                            paymentId: payment.id,
                            applicationId: payment.applicationId,
                            type: payment.type,
                            status: notification.status,
                        })
                    } else {
                        logger.debug({
                            message: 'Skipping payment webhook for nonterminal status',
                            paymentId: payment.id,
                            applicationId: payment.applicationId,
                            type: payment.type,
                            status: notification.status,
                        })
                    }
                    return paymentRecord(updated)
                },
                { isolationLevel: 'Serializable' },
            )
        } catch (error) {
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                (error.code === 'P2034' || error.code === 'P2002')
            ) {
                logger.warn({
                    message: 'Provider notification transaction conflicted',
                    paymentId: notification.paymentId,
                    status: notification.status,
                })
                throw new ConflictError()
            }
            throw error
        }
    }
}
