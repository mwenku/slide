import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'
import { logger } from '../../logger'

export async function getCollection(context: ApplicationContext, paymentId: unknown, repository: PaymentRepository) {
    const input = validateInput(PaymentParams, { paymentId })
    const collection = await repository.get(context.applicationId, 'collection', input.paymentId)
    if (!collection) {
        logger.warn({
            message: 'Collection lookup rejected for missing or unowned payment',
            applicationId: context.applicationId,
            paymentId: input.paymentId,
            type: 'collection',
        })
        throw new NotFoundError()
    }
    return successResponse({ collection: paymentAmounts(collection) })
}
