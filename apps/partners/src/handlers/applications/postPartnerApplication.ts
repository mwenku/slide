import type { PartnerApplicationRepository } from '@slide/core'
import { CreatePartnerApplicationRequest, generateApiKey, validateInput } from '@slide/core'
import { randomBytes, randomUUID } from 'node:crypto'
import { successResponse } from '../../../utils/endpointResponses'

export async function postPartnerApplication(
    partnerId: string,
    body: unknown,
    applicationRepository: PartnerApplicationRepository,
) {
    const input = validateInput(CreatePartnerApplicationRequest, body)
    const { name, ...configuration } = input
    const webhookSecret =
        (input.webhookUrl || input.collectionWebhookUrl || input.payoutWebhookUrl) && input.webhookSecret === undefined
            ? randomBytes(32).toString('hex')
            : undefined
    if (webhookSecret !== undefined) {
        configuration.webhookSecret = webhookSecret
    }
    const { apiKey, record } = generateApiKey()
    const applicationDetails = { id: randomUUID(), partnerId, name, active: true, createdAt: new Date() }
    const application =
        Object.keys(configuration).length === 0
            ? await applicationRepository.create(applicationDetails, record)
            : await applicationRepository.create(applicationDetails, record, configuration)
    return successResponse({ application, apiKey, ...(webhookSecret !== undefined && { webhookSecret }) })
}
