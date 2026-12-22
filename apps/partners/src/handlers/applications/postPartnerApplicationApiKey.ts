import type { PartnerApplicationRepository } from '@slide/core'
import { generateApiKey, PartnerApplicationParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function postPartnerApplicationApiKey(
    partnerId: string,
    appId: string,
    applicationRepository: PartnerApplicationRepository,
) {
    const { appId: applicationId } = validateInput(PartnerApplicationParams, { appId })
    const { apiKey, record } = generateApiKey()
    await applicationRepository.rotateApiKey({ partnerId, applicationId }, record, undefined)
    return successResponse({ apiKey })
}
