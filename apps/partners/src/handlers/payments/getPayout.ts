import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, PaymentParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'
import { logger } from '../../logger'

export async function getPayout(context: ApplicationContext, paymentId: unknown, repository: PaymentRepository) {
    const input = validateInput(PaymentParams, { paymentId })
    const payout = await repository.get(context.applicationId, 'payout', input.paymentId)
    if (!payout) {
        logger.warn({
            message: 'Payout lookup rejected for missing or unowned payment',
            applicationId: context.applicationId,
            paymentId: input.paymentId,
            type: 'payout',
        })
        throw new NotFoundError()
    }
    return successResponse({ payout: paymentAmounts(payout) })
}
