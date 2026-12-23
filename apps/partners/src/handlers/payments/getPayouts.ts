import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { decodeCursor, GetAdminPartnersQueryParams, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'

export async function getPayouts(context: ApplicationContext, query: unknown, repository: PaymentRepository) {
    const input = validateInput(GetAdminPartnersQueryParams, query)
    const records = await repository.list(context.applicationId, 'payout', input.limit + 1, decodeCursor(input.cursor))
    const { items: payouts, cursor } = paginate(records, input.limit)
    return successResponse({ payouts: payouts.map(paymentAmounts), ...(cursor && { cursor }) })
}
