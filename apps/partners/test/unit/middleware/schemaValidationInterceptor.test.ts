import { NotFoundError, ValidationError } from '@slide/core'
import { lastValueFrom, of, throwError } from 'rxjs'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { PaymentController } from '../../../src/handlers/payments/paymentController'
import { ProviderWebhookController } from '../../../src/handlers/payments/providerWebhookController'
import { logger } from '../../../src/logger'
import { givenPartnerResponse, givenSchemaValidation } from './givenSchemaValidation'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

describe('SchemaValidationInterceptor', () => {
    it('records request handling and completion without recording the response body', async () => {
        const log = jest.fn()
        const warn = jest.fn()
        logger.log = log
        logger.warn = warn
        const { interceptor, context, next } = givenSchemaValidation()

        await lastValueFrom(interceptor.intercept(context, next))

        expect(log.mock.calls).toStrictEqual([
            [{ message: 'Handling partner request', handler: 'getAdminPartner' }],
            [{ message: 'Partner request completed', handler: 'getAdminPartner' }],
        ])
        expect(warn.mock.calls).toStrictEqual([])
    })

    it('records the validation rejection flow before invoking the handler', () => {
        const log = jest.fn()
        const warn = jest.fn()
        logger.log = log
        logger.warn = warn
        const { interceptor, context, next } = givenSchemaValidation(undefined, undefined, {
            body: { privateValue: 'private-input' },
        })

        expect(() => interceptor.intercept(context, next)).toThrow(ValidationError)

        expect(log.mock.calls).toStrictEqual([[{ message: 'Handling partner request', handler: 'getAdminPartner' }]])
        expect(warn.mock.calls).toStrictEqual([
            [{ message: 'Rejecting request validation', handler: 'getAdminPartner' }],
        ])
        expect(next.handle.mock.calls).toStrictEqual([])
    })

    it('records failed handler flow using its public status only', async () => {
        const warn = jest.fn()
        logger.warn = warn
        const { interceptor, context, next } = givenSchemaValidation()
        const error = new NotFoundError()
        next.handle.mockReturnValueOnce(throwError(() => error))

        await expect(lastValueFrom(interceptor.intercept(context, next))).rejects.toBe(error)

        expect(warn.mock.calls).toStrictEqual([
            [{ message: 'Partner request failed', handler: 'getAdminPartner', statusCode: 404 }],
        ])
    })

    it('validates the response after serializing dates into the public JSON contract', async () => {
        const { interceptor, context, next } = givenSchemaValidation()

        await expect(lastValueFrom(interceptor.intercept(context, next))).resolves.toStrictEqual({
            ...givenPartnerResponse(),
            data: { partner: { ...givenPartnerResponse().data.partner, createdAt: '2026-12-22T00:00:00.000Z' } },
        })
        expect(next.handle.mock.calls).toStrictEqual([[]])
    })

    it('validates the unenveloped public health response', async () => {
        const response = { status: 'ok', service: 'partners' }
        const { interceptor, context, next } = givenSchemaValidation(HealthController.prototype.getHealth, response, {
            params: {},
        })

        await expect(lastValueFrom(interceptor.intercept(context, next))).resolves.toStrictEqual(response)
    })

    it.each<{ changes: Record<string, unknown>; errors: Record<string, string[]> }>([
        { changes: { body: { unexpected: true } }, errors: { _root: ['Unrecognized key: "unexpected"'] } },
        { changes: { query: { unexpected: 'true' } }, errors: { _root: ['Unrecognized key: "unexpected"'] } },
        { changes: { params: { partnerId: 'invalid' } }, errors: { partnerId: ['Invalid UUID'] } },
        { changes: { headers: { accept: 1 } }, errors: { accept: ['Invalid input'] } },
    ])('rejects invalid request fields before invoking the handler: $changes', ({ changes, errors }) => {
        const { interceptor, context, next } = givenSchemaValidation(undefined, undefined, changes)
        let receivedError: unknown
        try {
            interceptor.intercept(context, next)
        } catch (error) {
            receivedError = error
        }

        expect(receivedError).toStrictEqual(new ValidationError(errors))
        expect(next.handle.mock.calls).toStrictEqual([])
    })

    it.each([
        { response: { ...givenPartnerResponse(), unexpected: true }, path: '', code: 'unrecognized_keys' },
        { response: { message: 'Changed', data: givenPartnerResponse().data }, path: 'message', code: 'invalid_value' },
        { response: { message: 'Ok', data: {} }, path: 'data.partner', code: 'invalid_type' },
        {
            response: {
                message: 'Ok',
                data: { partner: { ...givenPartnerResponse().data.partner, privateToken: 'private-value' } },
            },
            path: 'data.partner',
            code: 'unrecognized_keys',
        },
        {
            response: { message: 'Ok', data: { partner: { ...givenPartnerResponse().data.partner, active: 'true' } } },
            path: 'data.partner.active',
            code: 'invalid_type',
        },
    ])('rejects changed responses at $path and logs only contract locations', async ({ response, path, code }) => {
        const logError = jest.fn()
        logger.error = logError
        const { interceptor, context, next } = givenSchemaValidation(undefined, response)

        await expect(lastValueFrom(interceptor.intercept(context, next))).rejects.toStrictEqual(
            new Error('Response contract validation failed'),
        )
        expect(logError.mock.calls).toStrictEqual([
            [
                {
                    message: 'Response contract validation failed',
                    handler: 'getAdminPartner',
                    issues: [{ path, code }],
                },
            ],
        ])
    })

    it.each([
        { response: 1n, errorType: TypeError },
        { response: undefined, errorType: SyntaxError },
        { response: { value: 1n }, errorType: TypeError },
    ])('rejects responses that cannot be represented as JSON: $response', async ({ response, errorType }) => {
        const { interceptor, context, next } = givenSchemaValidation()
        next.handle.mockReturnValueOnce(of(response))

        await expect(lastValueFrom(interceptor.intercept(context, next))).rejects.toBeInstanceOf(errorType)
    })

    it('preserves handler failures without treating them as responses', async () => {
        const { interceptor, context, next } = givenSchemaValidation()
        const error = new Error('Repository failed')
        next.handle.mockReturnValueOnce(throwError(() => error))

        await expect(lastValueFrom(interceptor.intercept(context, next))).rejects.toBe(error)
    })

    it('rejects handlers with no registered schema', () => {
        const { interceptor, context, next } = givenSchemaValidation(function unregisteredHandler() {})

        expect(() => interceptor.intercept(context, next)).toThrow(new Error('Endpoint schema is not configured'))
        expect(next.handle.mock.calls).toStrictEqual([])
    })

    it('rejects missing payment idempotency headers before invoking the handler', () => {
        const { interceptor, context, next } = givenSchemaValidation(
            PaymentController.prototype.postCollection,
            undefined,
            {
                params: {},
                body: {
                    amount: 100,
                    currency: 'ZMW',
                    reference: 'order-123',
                    phoneNumber: '+260977123456',
                    operator: 'mtn',
                },
            },
        )

        expect(() => interceptor.intercept(context, next)).toThrow(ValidationError)
        expect(next.handle.mock.calls).toStrictEqual([])
    })

    it('accepts the payment idempotency header alongside regular HTTP headers', async () => {
        const { interceptor, context, next } = givenSchemaValidation(
            PaymentController.prototype.postCollection,
            undefined,
            {
                params: {},
                body: {
                    amount: 100,
                    currency: 'ZMW',
                    reference: 'order-123',
                    phoneNumber: '+260977123456',
                    operator: 'mtn',
                },
                headers: { 'idempotency-key': 'payment-123', accept: 'application/json' },
            },
        )
        const error = new Error('Provider is not configured')
        next.handle.mockReturnValueOnce(throwError(() => error))

        await expect(lastValueFrom(interceptor.intercept(context, next))).rejects.toBe(error)
        expect(next.handle.mock.calls).toStrictEqual([[]])
    })

    it('preserves raw webhook bytes for provider verification', async () => {
        const rawBody = Buffer.from('{"provider":"signed"}')
        const response = { message: 'Ok', data: { received: true } }
        const { interceptor, context, next, request } = givenSchemaValidation(
            ProviderWebhookController.prototype.postMtnProviderCallback,
            response,
            {
                params: {},
                body: { provider: 'signed' },
                rawBody,
            },
        )

        await expect(lastValueFrom(interceptor.intercept(context, next))).resolves.toStrictEqual(response)
        expect(request.rawBody).toBe(rawBody)
    })

    it('rejects raw webhook bodies that are not bytes before invoking the handler', () => {
        const { interceptor, context, next } = givenSchemaValidation(
            ProviderWebhookController.prototype.postMtnProviderCallback,
            undefined,
            {
                params: {},
                rawBody: 'signed',
            },
        )

        expect(() => interceptor.intercept(context, next)).toThrow(ValidationError)
        expect(next.handle.mock.calls).toStrictEqual([])
    })
})
