import type { PartnerApplicationRepository } from '@slide/core'
import { decodeCursor, GetPartnerApplicationsQueryParams, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getPartnerApplications(
    partnerId: string,
    query: unknown,
    applicationRepository: PartnerApplicationRepository,
) {
    const input = validateInput(GetPartnerApplicationsQueryParams, query)
    const cursor = decodeCursor(input.cursor)
    const records = await applicationRepository.list(partnerId, input.limit + 1, cursor)
    const { items: apps, ...pagination } = paginate(records, input.limit)
    return successResponse({ apps, ...pagination })
}
