import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getPayout(context: ApplicationContext, paymentId: unknown, repository: PaymentRepository) {
    const input = validateInput(PaymentParams, { paymentId })
    const payout = await repository.get(context.applicationId, 'payout', input.paymentId)
    if (!payout) {
        throw new NotFoundError()
    }
    return successResponse({ payout })
}
