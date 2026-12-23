import type { Application, OutboxJob, Partner, Payment } from '@prisma/client'
import type { Operator, PaymentProvider, PaymentType, ProviderRequest, ProviderResult } from '@slide/core'
import { PaymentWorker } from '../../../src/async/paymentWorker'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import type { Database } from '../../../src/database'
import type { PrismaPaymentRepository } from '../../../src/repositories/paymentRepository'

export const workerTime = new Date('2026-12-21T12:00:00.000Z')
const partnerId = '00000000-0000-4000-8000-000000000001'
const applicationId = '00000000-0000-4000-8000-000000000002'
const paymentId = '00000000-0000-4000-8000-000000000003'
const jobId = '00000000-0000-4000-8000-000000000004'

export function givenPartner(changes: Partial<Partner> = {}): Partner {
    return {
        id: partnerId,
        name: 'Partner',
        email: 'partner@example.com',
        active: true,
        createdAt: workerTime,
        ...changes,
    }
}

export function givenApplication(changes: Partial<Application> = {}): Application {
    return {
        id: applicationId,
        partnerId,
        name: 'Application',
        active: true,
        collateral: 15000n,
        reservedCollateral: 1500n,
        collectionFee: 0n,
        payoutFee: 0n,
        collectionWebhookUrl: 'https://hooks.example.com/collections',
        payoutWebhookUrl: 'https://hooks.example.com/payouts',
        webhookSecretEncrypted: 'encrypted-webhook-secret',
        createdAt: workerTime,
        ...changes,
    }
}

type WorkerPayment = Payment & { application: Application; partner: Partner }

export function givenPayment(changes: Partial<WorkerPayment> = {}): WorkerPayment {
    return {
        id: paymentId,
        partnerId,
        applicationId,
        type: 'collection',
        status: 'created',
        amount: 1500n,
        feeAmount: 0n,
        feeApplied: false,
        currency: 'ZMW',
        reference: 'order-123',
        phoneNumber: '+260977123456',
        operator: 'airtel',
        idempotencyKey: 'idempotency-123',
        requestDigest: 'request-digest',
        providerReference: null,
        sandbox: false,
        submissionAttempted: false,
        collateralReserved: false,
        collateralApplied: false,
        createdAt: workerTime,
        updatedAt: workerTime,
        application: givenApplication(),
        partner: givenPartner(),
        ...changes,
    }
}

export function givenJob(changes: Partial<OutboxJob> = {}): OutboxJob {
    return {
        id: jobId,
        paymentId,
        type: 'submitPayment',
        status: 'queued',
        attempts: 0,
        availableAt: workerTime,
        lockedAt: null,
        leaseToken: null,
        destination: null,
        secretEncrypted: null,
        payload: null,
        lastError: null,
        createdAt: workerTime,
        ...changes,
    }
}

export function givenDeliveryJob(changes: Partial<OutboxJob> = {}): OutboxJob {
    return givenJob({
        type: 'deliverWebhook',
        destination: 'https://hooks.example.com/collections',
        secretEncrypted: 'encrypted-webhook-secret',
        payload: givenWebhookPayload(),
        ...changes,
    })
}

export function givenWebhookPayload(payment = givenPayment({ status: 'successful', submissionAttempted: true })) {
    return {
        type: `${payment.type}.${payment.status}`,
        payment: {
            id: payment.id,
            partnerId: payment.partnerId,
            applicationId: payment.applicationId,
            type: payment.type,
            status: payment.status,
            amount: Number(payment.amount) / 100,
            feeAmount: Number(payment.feeAmount) / 100,
            feeApplied: payment.feeApplied,
            currency: payment.currency,
            reference: payment.reference,
            phoneNumber: payment.phoneNumber,
            operator: payment.operator,
            providerReference: payment.providerReference,
            sandbox: payment.sandbox,
            createdAt: payment.createdAt.toISOString(),
            updatedAt: payment.updatedAt.toISOString(),
        },
    }
}

export function givenWorker(providers: PaymentProviders = new PaymentProviders()) {
    const database = {
        outboxJob: { findFirst: jest.fn(), updateMany: jest.fn() },
        payment: { findUnique: jest.fn(), updateMany: jest.fn() },
    }
    const payments = { applyProviderNotification: jest.fn(), markUnknown: jest.fn() }
    const worker = new PaymentWorker(
        database as unknown as Database,
        payments as unknown as PrismaPaymentRepository,
        providers,
    )
    return { worker, database, payments }
}

export function givenProviderWorker() {
    const provider = {
        sandbox: false,
        pollIntervalMs: undefined as number | undefined,
        collect: jest.fn<Promise<ProviderResult>, [ProviderRequest]>(),
        payout: jest.fn<Promise<ProviderResult>, [ProviderRequest]>(),
        getStatus: jest.fn<Promise<ProviderResult>, [string, PaymentType?]>(),
        parseNotification: jest.fn(),
    }
    const providers = { get: jest.fn<PaymentProvider, [Operator, PaymentType?]>() }
    return { ...givenWorker(providers as unknown as PaymentProviders), provider, providers }
}

export function givenClaimedJob(fixture: ReturnType<typeof givenWorker>, job = givenJob()) {
    fixture.database.outboxJob.findFirst.mockResolvedValueOnce(job)
    fixture.database.outboxJob.updateMany.mockResolvedValueOnce({ count: 1 })
    return job
}

export function givenPaymentLookup(job = givenJob()) {
    return { where: { id: job.paymentId }, include: { application: true, partner: true } }
}

export function givenSubmissionClaim(payment = givenPayment()) {
    return {
        where: {
            id: payment.id,
            submissionAttempted: false,
            status: { in: ['created', 'unknown'] },
            application: { active: true },
            partner: { active: true },
        },
        data: { submissionAttempted: true },
    }
}

export function givenJobSelection() {
    return {
        availableAt: { lte: workerTime },
        OR: [{ status: 'queued' }, { status: 'processing', lockedAt: { lt: new Date('2026-12-21T11:59:00.000Z') } }],
    }
}

export function givenLeaseToken(fixture: ReturnType<typeof givenWorker>): string {
    const leaseToken = fixture.database.outboxJob.updateMany.mock.calls[0][0].data.leaseToken
    expect(leaseToken).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    return leaseToken
}

export function givenJobClaim(job: OutboxJob, leaseToken: string) {
    return {
        where: { id: job.id, ...givenJobSelection(), attempts: { lt: job.type === 'deliverWebhook' ? 3 : 10 } },
        data: { status: 'processing', lockedAt: workerTime, leaseToken, attempts: { increment: 1 } },
    }
}

export function givenExhaustedJobUpdate(job = givenJob()) {
    return {
        where: { id: job.id, ...givenJobSelection(), attempts: { gte: job.type === 'deliverWebhook' ? 3 : 10 } },
        data: {
            status: 'dead',
            lockedAt: null,
            leaseToken: null,
            lastError:
                job.type === 'submitPayment' ? 'Payment submission requires attention' : 'Webhook delivery failed',
        },
    }
}

export function expectCompletedJob(fixture: ReturnType<typeof givenWorker>, job = givenJob()) {
    const leaseToken = givenLeaseToken(fixture)
    expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
        [givenJobClaim(job, leaseToken)],
        [
            {
                where: { id: job.id, status: 'processing', leaseToken },
                data: { status: 'completed', lockedAt: null, leaseToken: null, lastError: null },
            },
        ],
    ])
}

export function expectRetriedJob(
    fixture: ReturnType<typeof givenWorker>,
    job = givenJob(),
    delay = 2000,
    status = 'queued',
) {
    const leaseToken = givenLeaseToken(fixture)
    expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
        [givenJobClaim(job, leaseToken)],
        [
            {
                where: { id: job.id, status: 'processing', leaseToken },
                data: {
                    status,
                    availableAt: new Date(workerTime.getTime() + delay),
                    lockedAt: null,
                    leaseToken: null,
                    lastError:
                        job.type === 'submitPayment'
                            ? 'Payment submission requires attention'
                            : 'Webhook delivery failed',
                },
            },
        ],
    ])
}

export function expectDeferredJob(fixture: ReturnType<typeof givenWorker>, job = givenJob(), delay = 30000) {
    const leaseToken = givenLeaseToken(fixture)
    expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([
        [givenJobClaim(job, leaseToken)],
        [
            {
                where: { id: job.id, status: 'processing', leaseToken },
                data: {
                    status: 'queued',
                    attempts: job.attempts,
                    availableAt: new Date(workerTime.getTime() + delay),
                    lockedAt: null,
                    leaseToken: null,
                    lastError: null,
                },
            },
        ],
    ])
}

export function givenProviderRequest(payment = givenPayment()) {
    return {
        paymentId: payment.id,
        amount: Number(payment.amount),
        currency: payment.currency,
        reference: payment.reference,
        phoneNumber: payment.phoneNumber,
        operator: payment.operator,
    }
}

export function givenNotification(
    payment = givenPayment(),
    result: ProviderResult = { reference: 'provider-reference', status: 'successful' },
) {
    return {
        paymentId: payment.id,
        operator: payment.operator,
        amount: Number(payment.amount),
        currency: payment.currency,
        reference: result.reference,
        status: result.status,
    }
}

export function givenDeferred<Value>() {
    let resolve!: (value: Value) => void
    let reject!: (error: Error) => void
    const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise
        reject = rejectPromise
    })
    return { promise, resolve, reject }
}
