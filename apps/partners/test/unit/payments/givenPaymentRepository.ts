import type { Payment, Transaction } from '@prisma/client'
import { Prisma } from '@prisma/client'
import type { PaymentInput, PaymentRecord, PaymentType, ProviderNotification } from '@slide/core'
import type { Database } from '../../../src/database'
import { PrismaPaymentRepository } from '../../../src/repositories/paymentRepository'

export { expectAdminError as expectPaymentError } from '../admin/givenAdmin'

export const context = {
    partnerId: '00000000-0000-4000-8000-000000000001',
    applicationId: '00000000-0000-4000-8000-000000000002',
}
export const paymentId = '00000000-0000-4000-8000-000000000003'
export const transactionId = '00000000-0000-4000-8000-000000000004'
export const idempotencyKey = 'request_123'
export const requestDigest = 'payment-request-digest'
export const transactionOptions = { isolationLevel: 'Serializable' }
export const applicationLookup = {
    where: { id: context.applicationId, partnerId: context.partnerId, active: true, partner: { active: true } },
}
export const notificationLookup = { where: { id: paymentId }, include: { application: true } }

export function givenPaymentInput(): PaymentInput {
    return { amount: 1250, currency: 'ZMW', reference: 'invoice-123', phoneNumber: '+260971234567', operator: 'mtn' }
}

export function givenStoredPayment(changes: Partial<Payment> = {}): Payment {
    return {
        id: paymentId,
        ...context,
        ...givenPaymentInput(),
        amount: 1250n,
        feeAmount: 0n,
        feeApplied: changes.status === 'successful',
        type: 'collection',
        status: 'created',
        providerReference: null,
        idempotencyKey,
        requestDigest,
        sandbox: false,
        submissionAttempted: false,
        collateralReserved: false,
        collateralApplied: false,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        updatedAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

export function givenPaymentRecord(changes: Partial<PaymentRecord> = {}): PaymentRecord {
    return {
        id: paymentId,
        ...context,
        ...givenPaymentInput(),
        feeAmount: 0,
        feeApplied: changes.status === 'successful',
        type: 'collection',
        status: 'created',
        providerReference: null,
        sandbox: false,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        updatedAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

export function givenStoredTransaction(changes: Partial<Transaction> = {}): Transaction {
    return {
        id: transactionId,
        paymentId,
        ...context,
        type: 'collection',
        amount: 1250n,
        feeAmount: 0n,
        currency: 'ZMW',
        reference: 'invoice-123',
        operator: 'mtn',
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

export function givenApplication(changes = {}) {
    return {
        id: context.applicationId,
        partnerId: context.partnerId,
        active: true,
        collateral: 10000n,
        reservedCollateral: 0n,
        collectionFee: 0n,
        payoutFee: 0n,
        collectionWebhookUrl: 'https://example.com/collections',
        payoutWebhookUrl: 'https://example.com/payouts',
        webhookSecretEncrypted: 'encrypted-secret',
        ...changes,
    }
}

export function givenNotification(changes: Partial<ProviderNotification> = {}): ProviderNotification {
    return {
        paymentId,
        operator: 'mtn',
        reference: 'provider-123',
        amount: 1250,
        currency: 'ZMW',
        status: 'successful',
        ...changes,
    }
}

export function givenCollectionCredit(amount = 1250n, applicationId = context.applicationId) {
    return {
        where: { id: applicationId, partnerId: context.partnerId },
        data: { collateral: { increment: amount } },
    }
}

export function givenPayoutReservation(amount = 1250n, applicationId = context.applicationId) {
    return {
        where: {
            id: applicationId,
            partnerId: context.partnerId,
            active: true,
            partner: { active: true },
            collateral: { gte: amount },
        },
        data: { collateral: { decrement: amount }, reservedCollateral: { increment: amount } },
    }
}

export function givenPayoutSettlement(
    status: ProviderNotification['status'],
    amount = 1250n,
    applicationId = context.applicationId,
) {
    return {
        where: { id: applicationId, partnerId: context.partnerId, reservedCollateral: { gte: amount } },
        data: {
            reservedCollateral: { decrement: amount },
            ...(status === 'failed' && { collateral: { increment: amount } }),
        },
    }
}

export function givenPrismaError(code: string) {
    return new Prisma.PrismaClientKnownRequestError('Database request failed', { code, clientVersion: '6.19.1' })
}

export function givenPaymentRepository() {
    const transaction = {
        application: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
        payment: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
        transaction: { create: jest.fn() },
        outboxJob: { create: jest.fn() },
        auditLog: { create: jest.fn() },
    }
    const database = {
        payment: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
        transaction: { findFirst: jest.fn(), findMany: jest.fn() },
        $transaction: jest.fn(async (operation: (client: typeof transaction) => Promise<unknown>) =>
            operation(transaction),
        ),
    }
    return { repository: new PrismaPaymentRepository(database as unknown as Database), database, transaction }
}

export function givenAcceptedCreation(
    type: PaymentType,
    sandbox = false,
    application = givenApplication(),
    input = givenPaymentInput(),
) {
    const fixture = givenPaymentRepository()
    fixture.transaction.application.findFirst.mockResolvedValueOnce(application)
    if (type === 'payout') {
        fixture.transaction.application.updateMany.mockResolvedValueOnce({ count: 1 })
    }
    fixture.transaction.payment.create.mockResolvedValueOnce(
        givenStoredPayment({
            amount: BigInt(input.amount),
            type,
            sandbox,
            feeAmount: type === 'collection' ? application.collectionFee : application.payoutFee,
            collateralReserved: type === 'payout',
        }),
    )
    fixture.transaction.transaction.create.mockImplementationOnce(async ({ data }) => data)
    fixture.transaction.outboxJob.create.mockResolvedValueOnce({})
    fixture.transaction.auditLog.create.mockResolvedValueOnce({})
    return fixture
}

export function expectNoPaymentWrites(transaction: ReturnType<typeof givenPaymentRepository>['transaction']) {
    expect(transaction.application.update.mock.calls).toStrictEqual([])
    expect(transaction.application.updateMany.mock.calls).toStrictEqual([])
    expect(transaction.payment.create.mock.calls).toStrictEqual([])
    expect(transaction.payment.update.mock.calls).toStrictEqual([])
    expect(transaction.transaction.create.mock.calls).toStrictEqual([])
    expect(transaction.outboxJob.create.mock.calls).toStrictEqual([])
    expect(transaction.auditLog.create.mock.calls).toStrictEqual([])
}

export function givenNotificationRepository(payment = givenStoredPayment(), application = givenApplication()) {
    const fixture = givenPaymentRepository()
    fixture.transaction.payment.findUnique.mockResolvedValueOnce({ ...payment, application })
    return fixture
}
