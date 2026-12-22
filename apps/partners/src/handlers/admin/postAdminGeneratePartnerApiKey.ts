import type { PartnerRepository } from '@slide/core'
import { AdminPartnerParams, ForbiddenError, NotFoundError, generateApiKey, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function postAdminGeneratePartnerApiKey(partnerId: unknown, partnerRepository: PartnerRepository) {
    const input = validateInput(AdminPartnerParams, { partnerId })
    const { apiKey, record } = generateApiKey()
    const result = await partnerRepository.rotateApiKey(input.partnerId, record)
    if (result === 'notFound') {
        throw new NotFoundError()
    }
    if (result === 'inactive') {
        throw new ForbiddenError()
    }
    return successResponse({ apiKey })
}
