import type { ApplicationContext, PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { ConflictError, createPaymentSchema, digestPaymentRequest, IdempotencyKey, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { logger } from '../../logger'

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
        logger.warn({
            message: 'Collection rejected for idempotency conflict',
            applicationId: context.applicationId,
            paymentId: existing.payment.id,
            type: 'collection',
        })
        throw new ConflictError('Idempotency key is already used for different payment instructions')
    }

    if (existing) {
        logger.log({
            message: 'Replaying existing collection',
            applicationId: context.applicationId,
            paymentId: existing.payment.id,
            type: 'collection',
        })
        return successResponse({ collection: existing.payment })
    }

    const provider = providers.get(input.operator, 'collection')

    logger.log({
        message: 'Creating new collection submission',
        partnerId: context.partnerId,
        applicationId: context.applicationId,
        type: 'collection',
    })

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
