import type { ApplicationContext, PartnerApplicationRepository } from '@slide/core'
import { NotFoundError } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { logger } from '../../logger'

export async function getPartnerConfig(
    context: ApplicationContext,
    applicationRepository: PartnerApplicationRepository,
) {
    const config = await applicationRepository.getConfig(context)
    if (!config) {
        logger.warn({
            message: 'Application configuration lookup rejected for unavailable application',
            partnerId: context.partnerId,
            applicationId: context.applicationId,
        })
        throw new NotFoundError()
    }
    return successResponse({ config })
}
