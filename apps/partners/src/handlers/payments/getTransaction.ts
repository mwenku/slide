import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, TransactionParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'
import { logger } from '../../logger'

export async function getApplicationTransaction(
    context: ApplicationContext,
    transactionId: unknown,
    repository: PaymentRepository,
) {
    const input = validateInput(TransactionParams, { transactionId })
    const transaction = await repository.getTransaction(context.applicationId, input.transactionId)
    if (!transaction) {
        logger.warn({
            message: 'Transaction lookup rejected for missing or unowned transaction',
            applicationId: context.applicationId,
            transactionId: input.transactionId,
        })
        throw new NotFoundError()
    }
    return successResponse({ transaction: paymentAmounts(transaction) })
}
