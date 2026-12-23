import type { ApplicationContext, PaymentProviderRegistry, PaymentRepository } from '@slide/core'
import { ConflictError, createPaymentSchema, digestPaymentRequest, IdempotencyKey, validateInput } from '@slide/core'
import { successResponse } from '../../../utils/endpointResponses'
import { kwachaToNgwee } from '../../../utils/money'
import { paymentAmounts } from '../../../utils/paymentAmounts'
import { logger } from '../../logger'

export async function postPayout(
    context: ApplicationContext,
    body: unknown,
    idempotencyKeyValue: unknown,
    repository: PaymentRepository,
    providers: PaymentProviderRegistry,
) {
    const instructions = validateInput(createPaymentSchema, body)
    const input = { ...instructions, amount: kwachaToNgwee(instructions.amount)! }

    const idempotencyKey = validateInput(IdempotencyKey, idempotencyKeyValue)
    const requestDigest = digestPaymentRequest('payout', input)
    const existing = await repository.findByIdempotency(context.applicationId, 'payout', idempotencyKey)

    if (existing && existing.requestDigest !== requestDigest) {
        logger.warn({
            message: 'Payout rejected for idempotency conflict',
            applicationId: context.applicationId,
            paymentId: existing.payment.id,
            type: 'payout',
        })
        throw new ConflictError('Idempotency key is already used for different payment instructions')
    }
    if (existing) {
        logger.log({
            message: 'Replaying existing payout',
            applicationId: context.applicationId,
            paymentId: existing.payment.id,
            type: 'payout',
        })
        return successResponse({ payout: paymentAmounts(existing.payment) })
    }

    const provider = providers.get(input.operator, 'payout')
    logger.log({
        message: 'Creating new payout submission',
        partnerId: context.partnerId,
        applicationId: context.applicationId,
        type: 'payout',
    })
    const payout = await repository.create(context, 'payout', input, idempotencyKey, requestDigest, provider.sandbox)

    return successResponse({ payout: paymentAmounts(payout) })
}
