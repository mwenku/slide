import { EmptyBodySchema, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { RecoveryRepository } from '../../async/recoveryRepository'

export async function postPaymentReconciliation(paymentId: unknown, body: unknown, repository: RecoveryRepository) {
    const input = validateInput(PaymentParams, { paymentId })
    validateInput(EmptyBodySchema, body)
    const job = await repository.reconcilePayment(input.paymentId)
    return successResponse({ job })
}
