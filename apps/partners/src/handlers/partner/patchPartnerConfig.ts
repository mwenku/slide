import type { ApplicationContext, PartnerApplicationRepository } from '@slide/core'
import { PatchPartnerApplicationWebhookConfigurationRequest, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function patchPartnerConfig(
    context: ApplicationContext,
    body: unknown,
    applicationRepository: PartnerApplicationRepository,
) {
    const input = validateInput(PatchPartnerApplicationWebhookConfigurationRequest, body)
    const config = await applicationRepository.updateWebhookConfiguration(context, input)
    return successResponse({ config })
}
