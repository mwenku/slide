import type { ApplicationContext, PartnerApplicationRepository } from '@slide/core'
import { generateApiKey } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function postPartnerApiKey(
    context: ApplicationContext,
    apiKeyId: string,
    applicationRepository: PartnerApplicationRepository,
) {
    const { apiKey, record } = generateApiKey()
    await applicationRepository.rotateApiKey(context, record, apiKeyId)
    return successResponse({ apiKey })
}
