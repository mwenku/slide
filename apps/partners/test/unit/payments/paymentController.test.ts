import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    PATH_METADATA,
    ROUTE_ARGS_METADATA,
} from '@nestjs/common/constants'
import { RouteParamtypes } from '@nestjs/common/enums/route-paramtypes.enum'
import { NotFoundError, ValidationError } from '@slide/core'
import 'reflect-metadata'
import type { ApplicationRequest } from '../../../src/auth'
import { ApplicationGuard } from '../../../src/auth'
import type { PaymentProviders } from '../../../src/clients/paymentProviders'
import { PaymentController } from '../../../src/handlers/payments/paymentController'
import type { PrismaPaymentRepository } from '../../../src/repositories/paymentRepository'
import {
    expectPaymentHttpError,
    expectPaymentHttpProviderCalls,
    expectPaymentHttpRepositoryCalls,
    givenPaymentHttpContext,
    givenPaymentHttpCursor,
    givenPaymentHttpDigest,
    givenPaymentHttpInput,
    givenPaymentHttpInstructions,
    givenPaymentHttpProvider,
    givenPaymentHttpProviders,
    givenPaymentHttpRecord,
    givenPaymentHttpRepository,
    givenPaymentHttpResponse,
    givenPaymentHttpTransaction,
} from './givenPaymentHttp'

jest.mock('../../../src/auth', () => ({ ApplicationGuard: class {} }))
jest.mock('../../../src/repositories/paymentRepository', () => ({ PrismaPaymentRepository: class {} }))

function givenPaymentController() {
    const repository = givenPaymentHttpRepository()
    const providers = givenPaymentHttpProviders()
    const request = {
        ...givenPaymentHttpContext(),
        apiKeyId: '00000000-0000-4000-8000-000000000007',
        params: { appId: '00000000-0000-4000-8000-000000000008' },
        headers: { 'x-api-key': 'runtime-key', 'idempotency-key': 'payment-key-123' },
        socket: { remoteAddress: '127.0.0.1' },
    } as unknown as ApplicationRequest
    const controller = new PaymentController(
        repository as unknown as PrismaPaymentRepository,
        providers as unknown as PaymentProviders,
    )
    return { controller, repository, providers, request }
}

function givenPaymentRouteArguments(parameterType: RouteParamtypes, data?: string) {
    return {
        [`${RouteParamtypes.REQUEST}:0`]: { index: 0, data: undefined, pipes: [] },
        [`${parameterType}:1`]: { index: 1, data, pipes: [] },
    }
}

describe('PaymentController metadata', () => {
    it('requires ApplicationGuard on the complete application-scoped route group', () => {
        expect(Reflect.getMetadata(PATH_METADATA, PaymentController)).toBe('/')
        expect(Reflect.getMetadata(GUARDS_METADATA, PaymentController)).toStrictEqual([ApplicationGuard])
    })

    it.each([
        {
            method: 'postCollection',
            path: 'collections',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            parameterType: RouteParamtypes.BODY,
            parameter: undefined,
        },
        {
            method: 'postPayout',
            path: 'payouts',
            requestMethod: RequestMethod.POST,
            statusCode: 200,
            parameterType: RouteParamtypes.BODY,
            parameter: undefined,
        },
        {
            method: 'getCollections',
            path: 'collections',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.QUERY,
            parameter: undefined,
        },
        {
            method: 'getPayouts',
            path: 'payouts',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.QUERY,
            parameter: undefined,
        },
        {
            method: 'getCollection',
            path: 'collections/:collectionId',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.PARAM,
            parameter: 'collectionId',
        },
        {
            method: 'getPayout',
            path: 'payouts/:payoutId',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.PARAM,
            parameter: 'payoutId',
        },
        {
            method: 'getTransactions',
            path: 'transactions',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.QUERY,
            parameter: undefined,
        },
        {
            method: 'getTransaction',
            path: 'transactions/:transactionId',
            requestMethod: RequestMethod.GET,
            statusCode: undefined,
            parameterType: RouteParamtypes.PARAM,
            parameter: 'transactionId',
        },
    ] as const)(
        'registers $method with its exact route and request bindings without an application path parameter',
        ({ method, path, requestMethod, statusCode, parameterType, parameter }) => {
            const handler = PaymentController.prototype[method]
            const argumentsMetadata = givenPaymentRouteArguments(parameterType, parameter)
            const expectedArguments =
                requestMethod === RequestMethod.POST
                    ? {
                          ...argumentsMetadata,
                          [`${RouteParamtypes.HEADERS}:2`]: { index: 2, data: 'idempotency-key', pipes: [] },
                      }
                    : argumentsMetadata

            expect({
                path: Reflect.getMetadata(PATH_METADATA, handler),
                requestMethod: Reflect.getMetadata(METHOD_METADATA, handler),
                statusCode: Reflect.getMetadata(HTTP_CODE_METADATA, handler),
                guards: Reflect.getMetadata(GUARDS_METADATA, handler),
                arguments: Reflect.getMetadata(ROUTE_ARGS_METADATA, PaymentController, method),
            }).toStrictEqual({ path, requestMethod, statusCode, guards: undefined, arguments: expectedArguments })
        },
    )
})

describe.each([
    { method: 'postCollection', type: 'collection', field: 'collection' },
    { method: 'postPayout', type: 'payout', field: 'payout' },
] as const)('PaymentController.$method', ({ method, type, field }) => {
    it('passes only authenticated identifiers to creation from a request with headers and socket fields', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const input = givenPaymentHttpInput()
        const payment = givenPaymentHttpRecord({ type })
        const provider = givenPaymentHttpProvider()
        repository.findByIdempotency.mockResolvedValueOnce(null)
        providers.get.mockReturnValueOnce(provider)
        repository.create.mockResolvedValueOnce(payment)

        await expect(
            controller[method](request, { ...input, reference: ' order-123 ' }, 'payment-key-123'),
        ).resolves.toStrictEqual({ message: 'Ok', data: { [field]: givenPaymentHttpResponse(payment) } })
        expectPaymentHttpRepositoryCalls(repository, {
            findByIdempotency: [[request.applicationId, type, 'payment-key-123']],
            create: [
                [
                    { partnerId: request.partnerId, applicationId: request.applicationId },
                    type,
                    givenPaymentHttpInstructions(input),
                    'payment-key-123',
                    givenPaymentHttpDigest(type),
                    true,
                ],
            ],
        })
        expect(providers.get.mock.calls).toStrictEqual([['airtel', type]])
        expectPaymentHttpProviderCalls(provider)
    })

    it('rejects a caller-supplied application identifier before lookup or creation', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller[method](
                request,
                { ...givenPaymentHttpInput(), applicationId: request.params.appId },
                'payment-key-123',
            ),
            new ValidationError({
                _root: ['Unrecognized key: "applicationId"'],
            }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('rejects a missing idempotency header before lookup or creation', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller[method](request, givenPaymentHttpInput(), undefined),
            new ValidationError({ _root: ['Invalid input: expected string, received undefined'] }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('preserves a dependency failure without returning a success envelope', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const error = new Error('Payment lookup failed')
        repository.findByIdempotency.mockRejectedValueOnce(error)

        await expect(controller[method](request, givenPaymentHttpInput(), 'payment-key-123')).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, {
            findByIdempotency: [[request.applicationId, type, 'payment-key-123']],
        })
        expect(providers.get.mock.calls).toStrictEqual([])
    })
})

describe.each([
    { method: 'getCollections', type: 'collection', field: 'collections' },
    { method: 'getPayouts', type: 'payout', field: 'payouts' },
] as const)('PaymentController.$method', ({ method, type, field }) => {
    it('passes pagination and reads only the authenticated application', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const payment = givenPaymentHttpRecord({ type })
        const incoming = givenPaymentHttpCursor()
        repository.list.mockResolvedValueOnce([payment])

        await expect(
            controller[method](request, { limit: '1', cursor: incoming.encodedCursor }),
        ).resolves.toStrictEqual({ message: 'Ok', data: { [field]: [givenPaymentHttpResponse(payment)] } })
        expectPaymentHttpRepositoryCalls(repository, { list: [[request.applicationId, type, 2, incoming.cursor]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('rejects invalid pagination before reading', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller[method](request, { limit: '101' }),
            new ValidationError({ limit: ['Too big: expected number to be <=100'] }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('propagates a repository list failure', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const error = new Error('Payment list failed')
        repository.list.mockRejectedValueOnce(error)

        await expect(controller[method](request, {})).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { list: [[request.applicationId, type, 21, undefined]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })
})

describe.each([
    { method: 'getCollection', type: 'collection', field: 'collection' },
    { method: 'getPayout', type: 'payout', field: 'payout' },
] as const)('PaymentController.$method', ({ method, type, field }) => {
    it('reads the path-selected payment from the authenticated application', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const payment = givenPaymentHttpRecord({ type })
        repository.get.mockResolvedValueOnce(payment)

        await expect(controller[method](request, payment.id)).resolves.toStrictEqual({
            message: 'Ok',
            data: { [field]: givenPaymentHttpResponse(payment) },
        })
        expectPaymentHttpRepositoryCalls(repository, { get: [[request.applicationId, type, payment.id]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('rejects an invalid path identifier before reading', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller[method](request, 'invalid'),
            new ValidationError({ paymentId: ['Invalid UUID'] }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('propagates the absence of a payment in the authenticated scope', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const payment = givenPaymentHttpRecord()
        repository.get.mockResolvedValueOnce(null)

        await expectPaymentHttpError(controller[method](request, payment.id), new NotFoundError())
        expectPaymentHttpRepositoryCalls(repository, { get: [[request.applicationId, type, payment.id]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })
})

describe('PaymentController transactions', () => {
    it('lists transactions using the authenticated request and complete pagination query', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const transaction = givenPaymentHttpTransaction()
        const incoming = givenPaymentHttpCursor()
        repository.listTransactions.mockResolvedValueOnce([transaction])

        await expect(
            controller.getTransactions(request, { limit: '1', cursor: incoming.encodedCursor }),
        ).resolves.toStrictEqual({ message: 'Ok', data: { transactions: [givenPaymentHttpResponse(transaction)] } })
        expectPaymentHttpRepositoryCalls(repository, {
            listTransactions: [[request.applicationId, 2, incoming.cursor]],
        })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('rejects a transaction query that supplies another application', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller.getTransactions(request, { applicationId: request.params.appId }),
            new ValidationError({ _root: ['Unrecognized key: "applicationId"'] }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('propagates a transaction listing failure', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const error = new Error('Transaction list failed')
        repository.listTransactions.mockRejectedValueOnce(error)

        await expect(controller.getTransactions(request, {})).rejects.toBe(error)
        expectPaymentHttpRepositoryCalls(repository, { listTransactions: [[request.applicationId, 21, undefined]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('reads the path-selected transaction from the authenticated application', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const transaction = givenPaymentHttpTransaction()
        repository.getTransaction.mockResolvedValueOnce(transaction)

        await expect(controller.getTransaction(request, transaction.id)).resolves.toStrictEqual({
            message: 'Ok',
            data: { transaction: givenPaymentHttpResponse(transaction) },
        })
        expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[request.applicationId, transaction.id]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('rejects an invalid transaction path before reading', async () => {
        const { controller, repository, providers, request } = givenPaymentController()

        await expectPaymentHttpError(
            controller.getTransaction(request, 'invalid'),
            new ValidationError({ transactionId: ['Invalid UUID'] }),
        )
        expectPaymentHttpRepositoryCalls(repository)
        expect(providers.get.mock.calls).toStrictEqual([])
    })

    it('propagates the absence of a transaction in the authenticated application', async () => {
        const { controller, repository, providers, request } = givenPaymentController()
        const transaction = givenPaymentHttpTransaction()
        repository.getTransaction.mockResolvedValueOnce(null)

        await expectPaymentHttpError(controller.getTransaction(request, transaction.id), new NotFoundError())
        expectPaymentHttpRepositoryCalls(repository, { getTransaction: [[request.applicationId, transaction.id]] })
        expect(providers.get.mock.calls).toStrictEqual([])
    })
})
