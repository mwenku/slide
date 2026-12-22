import type { PartnerRepository } from '@slide/core'
import { GetAdminPartnersQueryParams, decodeCursor, paginate, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getAdminPartners(query: unknown, partnerRepository: PartnerRepository) {
    const input = validateInput(GetAdminPartnersQueryParams, query)
    const cursor = decodeCursor(input.cursor)
    const records = await partnerRepository.list(input.limit + 1, cursor)
    const { items: partners, ...pagination } = paginate(records, input.limit)
    return successResponse({ partners, ...pagination })
}
