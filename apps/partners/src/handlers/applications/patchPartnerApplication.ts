import type { PartnerApplicationRepository } from '@slide/core'
import { PartnerApplicationParams, PatchPartnerApplicationRequest, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function patchPartnerApplication(
    partnerId: string,
    appId: string,
    body: unknown,
    applicationRepository: PartnerApplicationRepository,
) {
    const { appId: applicationId } = validateInput(PartnerApplicationParams, { appId })
    const input = validateInput(PatchPartnerApplicationRequest, body)
    const application = await applicationRepository.update({ partnerId, applicationId }, input)
    return successResponse({ application })
}
