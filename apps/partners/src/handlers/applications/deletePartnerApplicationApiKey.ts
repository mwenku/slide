import type { PartnerApplicationRepository } from '@slide/core'
import { PartnerApplicationParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function deletePartnerApplicationApiKey(
    partnerId: string,
    appId: string,
    applicationRepository: PartnerApplicationRepository,
) {
    const { appId: applicationId } = validateInput(PartnerApplicationParams, { appId })
    await applicationRepository.revokeApiKey({ partnerId, applicationId })
    return successResponse({})
}
