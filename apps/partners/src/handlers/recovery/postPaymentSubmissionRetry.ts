import { EmptyBodySchema, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { RecoveryRepository } from '../../async/recoveryRepository'

export async function postPaymentSubmissionRetry(
    paymentId: unknown,
    body: unknown,
    repository: Pick<RecoveryRepository, 'retryPaymentSubmission'>,
) {
    const params = validateInput(PaymentParams, { paymentId })
    validateInput(EmptyBodySchema, body)
    const job = await repository.retryPaymentSubmission(params.paymentId)
    return successResponse({ job })
}
