import type { Operator, PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { ProviderNotificationSchema, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function postProviderWebhook(
    operator: Operator,
    rawBody: Uint8Array,
    headers: Record<string, string | string[] | undefined>,
    providers: PaymentProviderRegistry,
    repository: PaymentRepository,
) {
    const provider = providers.get(operator)
    const parsed = await provider.parseNotification(rawBody, headers)
    if (parsed.operator !== operator) {
        throw new Error('Provider notification operator mismatch')
    }
    const notification = validateInput(ProviderNotificationSchema, parsed)
    await repository.applyProviderNotification(notification)
    return successResponse({ received: true })
}
