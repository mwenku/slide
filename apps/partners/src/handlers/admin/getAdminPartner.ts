import type { PartnerRepository } from '@slide/core'
import { AdminPartnerParams, NotFoundError, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getAdminPartner(partnerId: unknown, partnerRepository: PartnerRepository) {
    const input = validateInput(AdminPartnerParams, { partnerId })
    const partner = await partnerRepository.get(input.partnerId)
    if (!partner) {
        throw new NotFoundError()
    }
    return successResponse({ partner })
}
