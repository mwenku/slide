import type { RawBodyRequest } from '@nestjs/common'
import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
    ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants'
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum'
import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import type { Request } from 'express'
import 'reflect-metadata'
import { PaymentProviders } from '../../../src/clients/paymentProviders'
import { ProviderWebhookController } from '../../../src/handlers/payments/providerWebhookController'
import { logger } from '../../../src/logger'
import type { PrismaPaymentRepository } from '../../../src/repositories/paymentRepository'
import {
    expectPaymentHttpError,
    expectPaymentHttpProviderCalls,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpNotification,
    givenPaymentHttpProvider,
    givenPaymentHttpProviders,
    givenPaymentHttpRecord,
    givenPaymentHttpRepository,
} from './givenPaymentHttp'
import { providerCallbackRoutes } from './givenProviderCallbacks'

jest.mock('../../../src/repositories/paymentRepository', () => ({ PrismaPaymentRepository: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

beforeEach(() => jest.resetAllMocks())

type InvalidNotification = { changes: Record<string, unknown>; errors: Record<string, string[]> }

function givenProviderWebhookRequest(rawBody = Buffer.from([0, 255, 123, 32, 125, 10])) {
    return {
        rawBody,
        body: { parsed: 'different from raw bytes' },
        headers: {
            'content-type': 'application/json',
            'x-signature': ['signature-one', 'signature-two'],
            'x-optional': undefined,
        },
    } as unknown as RawBodyRequest<Request>
}

function givenProviderWebhookController() {
    const providers = givenPaymentHttpProviders()
    const provider = givenPaymentHttpProvider()
    const repository = givenPaymentHttpRepository()
    const controller = new ProviderWebhookController(
        providers as unknown as PaymentProviders,
        repository as unknown as PrismaPaymentRepository,
    )
    return { controller, provider, providers, repository }
}

describe('ProviderWebhookController metadata', () => {
    it('registers the provider webhook route group', () => {
        expect(Reflect.getMetadata(PATH_METADATA, ProviderWebhookController)).toBe('webhooks')
        expect(Reflect.getMetadata(GUARDS_METADATA, ProviderWebhookController)).toBeUndefined()
    })

    it.each(providerCallbackRoutes)('registers $method with the complete raw request binding', ({ method, path }) => {
        const handler = ProviderWebhookController.prototype[method]

        expect({
            path: Reflect.getMetadata(PATH_METADATA, handler),
            requestMethod: Reflect.getMetadata(METHOD_METADATA, handler),
            statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
            guards: Reflect.getMetadata(GUARDS_METADATA, handler),
            arguments: Reflect.getMetadata(ROUTE_ARGS_METADATA, ProviderWebhookController, method),
        }).toStrictEqual({
            path,
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            guards: undefined,
            arguments: { [`${RouteParamtypes.REQUEST}:0`]: { index: 0, data: undefined, pipes: [] } },
        })
    })

    it('exposes only the three provider callback methods', () => {
        expect(Object.getOwnPropertyNames(ProviderWebhookController.prototype)).toStrictEqual([
            'constructor',
            'postMtnProviderCallback',
            'postAirtelCollectionProviderCallback',
            'postAirtelPayoutProviderCallback',
        ])
    })
})

describe.each(providerCallbackRoutes)('ProviderWebhookController.$method', (callbackRoute) => {
    const { method, operator, otherOperator, expectedType } = callbackRoute
    const typeArguments = expectedType ? [expectedType] : []

    it.each(['pending', 'successful', 'failed', 'unknown'] as const)(
        'passes exact raw bytes and headers to the fixture parser and applies a valid %s notification',
        async (status) => {
            const { controller, provider, providers, repository } = givenProviderWebhookController()
            const request = givenProviderWebhookRequest()
            const notification = givenPaymentHttpNotification({ operator, status })
            providers.get.mockReturnValueOnce(provider)
            provider.parseNotification.mockResolvedValueOnce(notification)
            repository.applyProviderNotification.mockResolvedValueOnce(
                givenPaymentHttpRecord({ operator, type: expectedType ?? 'collection', status }),
            )

            await expect(controller[method](request)).resolves.toStrictEqual({
                message: 'Ok',
                data: { received: true },
            })
            expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
            expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
            expect(provider.parseNotification.mock.calls[0][0]).toBe(request.rawBody)
            expect(provider.parseNotification.mock.calls[0][1]).toBe(request.headers)
            expectPaymentHttpRepositoryCalls(repository, {
                applyProviderNotification: [[notification, ...typeArguments]],
            })
            expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { amount: 1, reference: 'a' },
        { amount: Number.MAX_SAFE_INTEGER, reference: 'a'.repeat(200) },
    ])('accepts callback amount and reference boundaries %j from the fixture parser', async (changes) => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        const notification = givenPaymentHttpNotification({ operator, ...changes })
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(notification)
        repository.applyProviderNotification.mockResolvedValueOnce(
            givenPaymentHttpRecord({
                operator,
                type: expectedType ?? 'collection',
                amount: changes.amount,
                status: 'successful',
            }),
        )

        await expect(controller[method](request)).resolves.toStrictEqual({ message: 'Ok', data: { received: true } })
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository, { applyProviderNotification: [[notification, ...typeArguments]] })
    })

    it('supplies empty bytes when rawBody is absent instead of serializing the parsed body', async () => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        delete request.rawBody
        const notification = givenPaymentHttpNotification({ operator })
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(notification)
        repository.applyProviderNotification.mockResolvedValueOnce(
            givenPaymentHttpRecord({ operator, type: expectedType ?? 'collection', status: 'successful' }),
        )

        await expect(controller[method](request)).resolves.toStrictEqual({ message: 'Ok', data: { received: true } })
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[Buffer.alloc(0), request.headers, ...typeArguments]])
        expect(provider.parseNotification.mock.calls[0][1]).toBe(request.headers)
        expectPaymentHttpRepositoryCalls(repository, { applyProviderNotification: [[notification, ...typeArguments]] })
    })

    it('rejects empty raw bytes when the fixture parser rejects them without writing', async () => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest(Buffer.alloc(0))
        const error = new Error('Raw callback bytes are required')
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockRejectedValueOnce(error)

        await expect(controller[method](request)).rejects.toBe(error)
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[Buffer.alloc(0), request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository)
    })

    it('rejects a callback parsed for the other operator before applying it', async () => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(givenPaymentHttpNotification({ operator: otherOperator }))

        await expect(controller[method](request)).rejects.toStrictEqual(
            new Error('Provider notification operator mismatch'),
        )
        expect(jest.mocked(logger.warn).mock.calls).toStrictEqual([
            [{ message: 'Provider notification rejected for operator mismatch', type: operator }],
        ])
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository)
    })

    it('preserves a parser rejection without writing any notification', async () => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        const error = new Error('Provider signature is invalid')
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockRejectedValueOnce(error)

        await expect(controller[method](request)).rejects.toBe(error)
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository)
    })

    it.each<InvalidNotification>([
        { changes: { paymentId: 'invalid' }, errors: { paymentId: ['Invalid UUID'] } },
        { changes: { reference: '' }, errors: { reference: ['Too small: expected string to have >=1 characters'] } },
        {
            changes: { reference: 'a'.repeat(201) },
            errors: { reference: ['Too big: expected string to have <=200 characters'] },
        },
        { changes: { amount: 0 }, errors: { amount: ['Too small: expected number to be >0'] } },
        { changes: { amount: 1.5 }, errors: { amount: ['Invalid input: expected int, received number'] } },
        {
            changes: { amount: Number.MAX_SAFE_INTEGER + 1 },
            errors: {
                amount: [
                    `Too big: expected int to be <=${Number.MAX_SAFE_INTEGER}`,
                    `Too big: expected number to be <=${Number.MAX_SAFE_INTEGER}`,
                ],
            },
        },
        { changes: { currency: 'USD' }, errors: { currency: ['Invalid input: expected "ZMW"'] } },
        {
            changes: { status: 'created' },
            errors: { status: ['Invalid option: expected one of "pending"|"successful"|"failed"|"unknown"'] },
        },
        { changes: { applicationId: 'another-application' }, errors: { _root: ['Unrecognized key: "applicationId"'] } },
    ])('rejects invalid parsed callback fields %j without applying them', async ({ changes, errors }) => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce({ ...givenPaymentHttpNotification({ operator }), ...changes })

        await expectPaymentHttpError(controller[method](request), new ValidationError(errors))
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository)
    })

    it.each([
        new NotFoundError(),
        new ConflictError('Provider notification does not match payment'),
        new Error('Notification persistence failed'),
    ])('propagates notification application failure %p', async (error) => {
        const { controller, provider, providers, repository } = givenProviderWebhookController()
        const request = givenProviderWebhookRequest()
        const notification = givenPaymentHttpNotification({ operator })
        providers.get.mockReturnValueOnce(provider)
        provider.parseNotification.mockResolvedValueOnce(notification)
        repository.applyProviderNotification.mockRejectedValueOnce(error)

        await expect(controller[method](request)).rejects.toBe(error)
        expect(providers.get.mock.calls).toStrictEqual([[operator, expectedType]])
        expectPaymentHttpProviderCalls(provider, [[request.rawBody, request.headers, ...typeArguments]])
        expectPaymentHttpRepositoryCalls(repository, { applyProviderNotification: [[notification, ...typeArguments]] })
    })

    it('returns 503 with the disabled factory before any repository call', async () => {
        const repository = givenPaymentHttpRepository()
        const controller = new ProviderWebhookController(
            new PaymentProviders(),
            repository as unknown as PrismaPaymentRepository,
        )

        await expectPaymentHttpError(
            controller[method](givenProviderWebhookRequest()),
            new ServiceUnavailableError(`${operator} provider is not configured`),
        )
        expectPaymentHttpRepositoryCalls(repository)
    })
})
