import { randomUUID } from 'node:crypto'
import type { PaymentRecord, TransactionRecord } from './Payment'

export function createTransactionRecord(payment: PaymentRecord): TransactionRecord {
    return {
        id: randomUUID(),
        paymentId: payment.id,
        partnerId: payment.partnerId,
        applicationId: payment.applicationId,
        type: payment.type,
        amount: payment.amount,
        feeAmount: payment.feeAmount,
        currency: payment.currency,
        reference: payment.reference,
        operator: payment.operator,
        createdAt: new Date(),
    }
}
