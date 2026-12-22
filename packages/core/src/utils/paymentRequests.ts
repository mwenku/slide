import { createHash } from 'node:crypto'
import type { PaymentInput, PaymentType } from '../entities/Payment'

export function digestPaymentRequest(type: PaymentType, input: PaymentInput) {
    return createHash('sha256')
        .update(
            JSON.stringify([type, input.amount, input.currency, input.reference, input.phoneNumber, input.operator]),
        )
        .digest('hex')
}
