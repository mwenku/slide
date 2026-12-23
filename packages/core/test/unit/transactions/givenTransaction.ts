import type { PaymentRecord, TransactionRecord } from '../../../src/entities/Payment'
import { partnerIdentifierPattern } from '../givenPartner'
import { givenPaymentContext } from '../payments/givenPayment'

export const transactionCursor = { id: '40000000-0000-4000-8000-000000000002', createdAt: '2026-12-20T00:00:00.000Z' }

export function givenTransaction(input: Partial<TransactionRecord> = {}): TransactionRecord {
    return {
        ...givenPaymentContext(),
        id: transactionCursor.id,
        paymentId: '30000000-0000-4000-8000-000000000002',
        type: 'collection',
        amount: 2500,
        feeAmount: 0,
        currency: 'ZMW',
        reference: 'Order 123',
        operator: 'airtel',
        createdAt: new Date(transactionCursor.createdAt),
        ...input,
    }
}

export function givenStoredTransaction(payment: PaymentRecord) {
    return {
        id: expect.stringMatching(partnerIdentifierPattern),
        paymentId: payment.id,
        partnerId: payment.partnerId,
        applicationId: payment.applicationId,
        type: payment.type,
        amount: payment.amount,
        feeAmount: payment.feeAmount,
        currency: payment.currency,
        reference: payment.reference,
        operator: payment.operator,
        createdAt: expect.any(Date),
    }
}
