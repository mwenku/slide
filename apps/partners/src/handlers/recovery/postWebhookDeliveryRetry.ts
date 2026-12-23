import { EmptyBodySchema, RecoveryJobParams, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import type { RecoveryRepository } from '../../async/recoveryRepository'

export async function postWebhookDeliveryRetry(jobId: unknown, body: unknown, repository: RecoveryRepository) {
    const input = validateInput(RecoveryJobParams, { jobId })
    validateInput(EmptyBodySchema, body)
    const job = await repository.retryWebhookDelivery(input.jobId)
    return successResponse({ job })
}
