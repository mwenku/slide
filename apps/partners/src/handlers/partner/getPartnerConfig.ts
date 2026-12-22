import type { ApplicationContext, PartnerApplicationRepository } from '@slide/core'
import { NotFoundError } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function getPartnerConfig(
    context: ApplicationContext,
    applicationRepository: PartnerApplicationRepository,
) {
    const config = await applicationRepository.getConfig(context)
    if (!config) {
        throw new NotFoundError()
    }
    return successResponse({ config })
}
