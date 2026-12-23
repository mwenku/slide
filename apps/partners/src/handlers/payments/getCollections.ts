import type { ApplicationContext, PaymentRepository } from '@slide/core'
import { decodeCursor, GetAdminPartnersQueryParams, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { paymentAmounts } from '../../../utils/paymentAmounts'

export async function getCollections(context: ApplicationContext, query: unknown, repository: PaymentRepository) {
    const input = validateInput(GetAdminPartnersQueryParams, query)
    const records = await repository.list(
        context.applicationId,
        'collection',
        input.limit + 1,
        decodeCursor(input.cursor),
    )
    const { items: collections, cursor } = paginate(records, input.limit)
    return successResponse({ collections: collections.map(paymentAmounts), ...(cursor && { cursor }) })
}
