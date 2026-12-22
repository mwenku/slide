import type { PartnerRepository } from '@slide/core'
import { createPartnerSchema, generateApiKey, validateInput } from '@slide/core'
import { randomUUID } from 'node:crypto'
import { successResponse } from '../../../utils/endpointResponses'

export async function postAdminPartner(body: unknown, partnerRepository: PartnerRepository) {
    const input = validateInput(createPartnerSchema, body)
    const { apiKey, record } = generateApiKey()
    const partner = await partnerRepository.create(
        {
            id: randomUUID(),
            name: input.name,
            email: input.email,
            active: true,
            createdAt: new Date(),
        },
        record,
    )
    return successResponse({ partner, apiKey })
}
