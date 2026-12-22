import type { PartnerApplicationRepository } from '@slide/core'
import { NotFoundError, PartnerApplicationParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getPartnerApplication(
    partnerId: string,
    appId: string,
    applicationRepository: PartnerApplicationRepository,
) {
    const { appId: applicationId } = validateInput(PartnerApplicationParams, { appId })
    const application = await applicationRepository.get({ partnerId, applicationId })
    if (!application) {
        throw new NotFoundError()
    }
    return successResponse({ application })
}
