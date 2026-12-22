import { ConflictError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { logger } from '../../../src/logger'
import {
    expectPaymentHttpError,
    expectPaymentHttpProviderCalls,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpNotification,
    givenPaymentHttpRecord,
} from './givenPaymentHttp'
import { expectProviderCallbackCalls, givenProviderCallbacks, providerCallbackRoutes } from './givenProviderCallbacks'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

describe.each(providerCallbackRoutes)('$method', ({ handler, operator, otherOperator, expectedType }) => {
    it.each(['pending', 'successful', 'failed', 'unknown'] as const)(
        'applies a valid %s notification with exact parser and repository arguments',
        async (status) => {
            const fixture = givenProviderCallbacks()
            const { rawBody, headers, provider, providers, repository } = fixture
            const notification = givenPaymentHttpNotification({ operator, status })
            providers.get.mockReturnValueOnce(provider)
            provider.parseNotification.mockResolvedValueOnce(notification)
            repository.applyProviderNotification.mockResolvedValueOnce(
                givenPaymentHttpRecord({ operator, type: expectedType ?? 'collection', status }),
            )

            await expect(handler(rawBody, headers, providers, repository)).resolves.toStrictEqual({
                message: 'Ok',
                data: { received: true },
            })
            expectProviderCallbackCalls(fixture, operator, expectedType, notification)
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        },
    )

    it('rejects a parsed notification for the other operator before applying it', async () => {
        const fixture = givenProviderCallbacks()
        const { rawBody, headers, provider, providers, repository } = fixture
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(givenPaymentHttpNotification({ operator: otherOperator }))

        await expect(handler(rawBody, headers, providers, repository)).rejects.toStrictEqual(
            new Error('Provider notification operator mismatch'),
        )
        expectProviderCallbackCalls(fixture, operator, expectedType)
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Provider notification rejected for operator mismatch', type: operator }],
        ])
    })

    it('validates the parsed notification before applying it', async () => {
        const fixture = givenProviderCallbacks()
        const { rawBody, headers, provider, providers, repository } = fixture
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce({
            ...givenPaymentHttpNotification({ operator }),
            status: 'created',
        })

        await expectPaymentHttpError(
            handler(rawBody, headers, providers, repository),
            new ValidationError({
                status: ['Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"'],
            }),
        )
        expectProviderCallbackCalls(fixture, operator, expectedType)
    })

    it('preserves a parser rejection without applying a notification', async () => {
        const fixture = givenProviderCallbacks()
        const { rawBody, headers, provider, providers, repository } = fixture
        const error = new Error('Provider signature is invalid')
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockRejectedValueOnce(error)

        await expect(handler(rawBody, headers, providers, repository)).rejects.toBe(error)
        expectProviderCallbackCalls(fixture, operator, expectedType)
    })

    it('preserves a repository rejection with the exact callback type', async () => {
        const fixture = givenProviderCallbacks()
        const { rawBody, headers, provider, providers, repository } = fixture
        const notification = givenPaymentHttpNotification({ operator })
        const error = new ConflictError('Provider notification does not match payment')
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(notification)
        repository.applyProviderNotification.mockRejectedValueOnce(error)

        await expect(handler(rawBody, headers, providers, repository)).rejects.toBe(error)
        expectProviderCallbackCalls(fixture, operator, expectedType, notification)
    })

    it('returns 503 for a disabled registry without parsing or applying a notification', async () => {
        const { rawBody, headers, provider, repository } = givenProviderCallbacks()

        await expectPaymentHttpError(
            handler(rawBody, headers, new PaymentProviders(), repository),
            new ServiceUnavailableError(`${operator} provider is not configured`),
        )
        expectPaymentHttpProviderCalls(provider)
        expectPaymentHttpRepositoryCalls(repository)
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Payment provider is not configured', operator }],
        ])
    })
})
