import type { ApplicationContext, PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { ConflictError, createPaymentSchema, digestPaymentRequest, IdempotencyKey, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'

export async function postCollection(
    context: ApplicationContext,
    body: unknown,
    idempotencyKeyValue: unknown,
    repository: PaymentRepository,
    providers: PaymentProviderRegistry,
) {
    const input = validateInput(createPaymentSchema, body)
    const idempotencyKey = validateInput(IdempotencyKey, idempotencyKeyValue)
    const requestDigest = digestPaymentRequest('collection', input)
    const existing = await repository.findByIdempotency(context.applicationId, 'collection', idempotencyKey)
    if (existing && existing.requestDigest !== requestDigest) {
        throw new ConflictError('Idempotency key is already used for different payment instructions')
    }
    if (existing) {
        return successResponse({ collection: existing.payment })
    }
    const provider = providers.get(input.operator)
    const collection = await repository.create(
        context,
        'collection',
        input,
        idempotencyKey,
        requestDigest,
        provider.sandbox,
    )
    return successResponse({ collection })
}
