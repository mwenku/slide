import type { PartnerRepository } from '@slide/core'
import { AdminPartnerParams, NotFoundError, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { logger } from '../../logger'

export async function getAdminPartner(partnerId: unknown, partnerRepository: PartnerRepository) {
    const input = validateInput(AdminPartnerParams, { partnerId })
    const partner = await partnerRepository.get(input.partnerId)
    if (!partner) {
        logger.warn({ message: 'Partner lookup rejected for missing partner', partnerId: input.partnerId })
        throw new NotFoundError()
    }
    return successResponse({ partner })
}
