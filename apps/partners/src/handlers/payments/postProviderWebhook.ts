import type { Operator, PaymentProviderRegistry, PaymentRepository, PaymentType } from '@slide/core'
import { ProviderNotificationSchema, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { logger } from '../../logger'

export async function postProviderWebhook(
    operator: Operator,
    rawBody: Uint8Array,
    headers: Record<string, string | string[] | undefined>,
    providers: PaymentProviderRegistry,
    repository: PaymentRepository,
    expectedType?: PaymentType,
) {
    const provider = providers.get(operator, expectedType)
    const parsed = expectedType
        ? await provider.parseNotification(rawBody, headers, expectedType)
        : await provider.parseNotification(rawBody, headers)

    if (parsed.operator !== operator) {
        logger.warn({ message: 'Provider notification rejected for operator mismatch', type: operator })
        throw new Error('Provider notification operator mismatch')
    }

    const notification = validateInput(ProviderNotificationSchema, parsed)

    if (expectedType) {
        await repository.applyProviderNotification(notification, expectedType)
    } else {
        await repository.applyProviderNotification(notification)
    }

    return successResponse({ received: true })
}
