import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { decodeCursor, GetAdminPartnersQueryParams, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'

export async function getTransactions(context: ApplicationContext, query: unknown, repository: PaymentRepository) {
    const input = validateInput(GetAdminPartnersQueryParams, query)
    const records = await repository.listTransactions(
        context.applicationId,
        input.limit + 1,
        decodeCursor(input.cursor),
    )
    const { items: transactions, cursor } = paginate(records, input.limit)
    return successResponse({ transactions: transactions.map(paymentAmounts), ...(cursor && { cursor }) })
}
