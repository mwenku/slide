import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { NotFoundError, TransactionParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getApplicationTransaction(
    context: ApplicationContext,
    transactionId: unknown,
    repository: PaymentRepository,
) {
    const input = validateInput(TransactionParams, { transactionId })
    const transaction = await repository.getTransaction(context.applicationId, input.transactionId)
    if (!transaction) {
        throw new NotFoundError()
    }
    return successResponse({ transaction })
}
