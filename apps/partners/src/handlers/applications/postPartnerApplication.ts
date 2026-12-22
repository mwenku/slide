import type { PartnerApplicationRepository } from '@slide/core'
import { CreatePartnerApplicationRequest, generateApiKey, validateInput } from '@slide/core'
import { randomUUID } from 'node:crypto'
import { successResponse } from '../../../utils/endpointResponses'

export async function postPartnerApplication(
    partnerId: string,
    body: unknown,
    applicationRepository: PartnerApplicationRepository,
) {
    const input = validateInput(CreatePartnerApplicationRequest, body)
    const { apiKey, record } = generateApiKey()
    const application = await applicationRepository.create(
        {
            id: randomUUID(),
            partnerId,
            name: input.name,
            active: true,
            createdAt: new Date(),
        },
        record,
    )
    return successResponse({ application, apiKey })
}
