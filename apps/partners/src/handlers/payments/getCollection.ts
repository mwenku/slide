import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getCollection(context: ApplicationContext, paymentId: unknown, repository: PaymentRepository) {
    const input = validateInput(PaymentParams, { paymentId })
    const collection = await repository.get(context.applicationId, 'collection', input.paymentId)
    if (!collection) {
        throw new NotFoundError()
    }
    return successResponse({ collection })
}
