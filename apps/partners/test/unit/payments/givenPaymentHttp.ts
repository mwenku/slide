import type {
    ApplicationContext,
    PaymentInput,
    PaymentRecord,
    PaymentRepository,
    PaymentType,
    ProviderNotification,
    TransactionRecord,
} from '@slide/core'
import { createHash } from 'node:crypto'

export { expectAdminError as expectPaymentHttpError } from '../admin/givenAdmin'

export function givenPaymentHttpContext(changes: Partial<ApplicationContext> = {}): ApplicationContext {
    return {
        partnerId: '00000000-0000-4000-8000-000000000001',
        applicationId: '00000000-0000-4000-8000-000000000002',
        ...changes,
    }
}

export function givenPaymentHttpInput(changes: Partial<PaymentInput> = {}): PaymentInput {
    return {
        amount: 15,
        currency: 'ZMW',
        reference: 'order-123',
        phoneNumber: '+260977123456',
        operator: 'airtel',
        ...changes,
    }
}

export function givenPaymentHttpRecord(changes: Partial<PaymentRecord> = {}): PaymentRecord {
    return {
        ...givenPaymentHttpContext(),
        ...givenPaymentHttpInput(),
        amount: 1500,
        id: '00000000-0000-4000-8000-000000000003',
        type: 'collection',
        status: 'created',
        feeAmount: 0,
        feeApplied: false,
        providerReference: null,
        sandbox: true,
        createdAt: new Date('2026-12-21T00:00:00.000Z'),
        updatedAt: new Date('2026-12-21T00:00:00.000Z'),
        ...changes,
    }
}

export function givenPaymentHttpTransaction(changes: Partial<TransactionRecord> = {}): TransactionRecord {
    const payment = givenPaymentHttpRecord()
    return {
        ...givenPaymentHttpContext(),
        id: '00000000-0000-4000-8000-000000000004',
        paymentId: payment.id,
        type: payment.type,
        amount: payment.amount,
        feeAmount: payment.feeAmount,
        currency: payment.currency,
        reference: payment.reference,
        operator: payment.operator,
        createdAt: payment.createdAt,
        ...changes,
    }
}

export function givenPaymentHttpNotification(changes: Partial<ProviderNotification> = {}): ProviderNotification {
    const payment = givenPaymentHttpRecord()
    return {
        paymentId: payment.id,
        operator: payment.operator,
        reference: 'provider-reference',
        amount: payment.amount,
        currency: payment.currency,
        status: 'successful',
        ...changes,
    }
}

export function givenPaymentHttpInstructions(input = givenPaymentHttpInput(), amount = 1500) {
    return { ...input, amount }
}

export function givenPaymentHttpResponse<Record extends { amount: number; feeAmount: number }>(record: Record) {
    return { ...record, amount: record.amount / 100, feeAmount: record.feeAmount / 100 }
}

export function givenPaymentHttpDigest(type: PaymentType, input = givenPaymentHttpInput(), amount = 1500) {
    return createHash('sha256')
        .update(JSON.stringify([type, amount, input.currency, input.reference, input.phoneNumber, input.operator]))
        .digest('hex')
}

export function givenPaymentHttpCursor(record: { id: string; createdAt: Date } = givenPaymentHttpRecord()) {
    const cursor = { id: record.id, createdAt: record.createdAt.toISOString() }
    return { cursor, encodedCursor: Buffer.from(JSON.stringify(cursor)).toString('base64url') }
}

export function givenPaymentHttpRepository() {
    return {
        findByIdempotency: jest.fn(),
        create: jest.fn(),
        get: jest.fn(),
        list: jest.fn(),
        getTransaction: jest.fn(),
        listTransactions: jest.fn(),
        applyProviderNotification: jest.fn(),
    }
}

export function givenPaymentHttpProvider(sandbox = true) {
    return { sandbox, collect: jest.fn(), payout: jest.fn(), getStatus: jest.fn(), parseNotification: jest.fn() }
}

export function givenPaymentHttpProviders() {
    return { get: jest.fn() }
}

export function expectPaymentHttpRepositoryCalls(
    repository: ReturnType<typeof givenPaymentHttpRepository>,
    calls: Partial<Record<keyof PaymentRepository, unknown[][]>> = {},
) {
    for (const method of Object.keys(repository) as (keyof PaymentRepository)[]) {
        expect(repository[method].mock.calls).toStrictEqual(calls[method] ?? [])
    }
}

export function expectPaymentHttpProviderCalls(
    provider: ReturnType<typeof givenPaymentHttpProvider>,
    parseCalls: unknown[][] = [],
) {
    expect(provider.collect.mock.calls).toStrictEqual([])
    expect(provider.payout.mock.calls).toStrictEqual([])
    expect(provider.getStatus.mock.calls).toStrictEqual([])
    expect(provider.parseNotification.mock.calls).toStrictEqual(parseCalls)
}
