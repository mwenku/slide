import type { Operator } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { postCollection } from '../../../src/handlers/payments/postCollection'
import { postPayout } from '../../../src/handlers/payments/postPayout'
import {
    expectPaymentHttpError,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpContext,
    givenPaymentHttpInput,
    givenPaymentHttpRepository,
} from './givenPaymentHttp'

function expectPaymentProviderUnavailable(providers: PaymentProviders, operator: Operator) {
    try {
        providers.get(operator)
    } catch (error) {
        expect(error).toBeInstanceOf(ServiceUnavailableError)
        const unavailableError = error as ServiceUnavailableError
        expect({ ...unavailableError, message: unavailableError.message }).toStrictEqual({
            statusCode: 503,
            message: `${operator} provider is not configured`,
        })
        return
    }
    throw new Error('Expected disabled payment provider')
}

describe('PaymentProviders', () => {
    it.each(['airtel', 'mtn'] as const)(
        'always rejects %s lookup with 503 without returning a simulator',
        (operator) => {
            const providers = new PaymentProviders()

            expectPaymentProviderUnavailable(providers, operator)
            expectPaymentProviderUnavailable(providers, operator)
        },
    )
})

describe.each([
    { name: 'postCollection', handler: postCollection, type: 'collection' },
    { name: 'postPayout', handler: postPayout, type: 'payout' },
] as const)('$name with disabled production providers', ({ handler, type }) => {
    it.each(['airtel', 'mtn'] as const)(
        'rejects new %s instructions before create can reserve collateral or write a payment',
        async (operator) => {
            const repository = givenPaymentHttpRepository()
            const context = givenPaymentHttpContext()
            repository.findByIdempotency.mockResolvedValueOnce(null)

            await expectPaymentHttpError(
                handler(
                    context,
                    givenPaymentHttpInput({ operator }),
                    'payment-key-123',
                    repository,
                    new PaymentProviders(),
                ),
                new ServiceUnavailableError(`${operator} provider is not configured`),
            )
            expectPaymentHttpRepositoryCalls(repository, {
                findByIdempotency: [[context.applicationId, type, 'payment-key-123']],
            })
        },
    )
})
