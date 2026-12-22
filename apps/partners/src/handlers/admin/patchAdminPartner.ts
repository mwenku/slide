import type { PartnerRepository } from '@slide/core'
import { AdminPartnerParams, NotFoundError, PatchAdminPartnerRequest, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { logger } from '../../logger'

export async function patchAdminPartner(partnerId: unknown, body: unknown, partnerRepository: PartnerRepository) {
    const parameters = validateInput(AdminPartnerParams, { partnerId })
    const input = validateInput(PatchAdminPartnerRequest, body)
    const partner = await partnerRepository.update(parameters.partnerId, input)
    if (!partner) {
        logger.warn({ message: 'Partner update rejected for missing partner', partnerId: parameters.partnerId })
        throw new NotFoundError()
    }
    return successResponse({ partner })
}
