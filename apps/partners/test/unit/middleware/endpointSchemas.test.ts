import { METHOD_METADATA, MODULE_METADATA } from '@nestjs/common/constants'
import { APP_INTERCEPTOR } from '@nestjs/core'
import {
    EmptyBodySchema,
    EmptyInputSchema,
    GetRecoveryJobsQueryParams,
    HttpHeadersSchema,
    PaymentParams,
    RecoveryJobParams,
    RecoveryJobResponseSchema,
    RecoveryJobsResponseSchema,
} from '@slide/core'
import 'reflect-metadata'
import { z } from 'zod'
import { AppModule } from '../../../src/app.module'
import { RecoveryController } from '../../../src/handlers/recovery/recoveryController'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import { SchemaValidationInterceptor } from '../../../src/middleware/schemaValidationInterceptor'

jest.mock('../../../src/database', () => ({ Database: class {} }))

function givenEndpointHandlers() {
    const controllers: { prototype: Record<string, Function> }[] = Reflect.getMetadata(
        MODULE_METADATA.CONTROLLERS,
        AppModule,
    )
    return controllers.flatMap((controller) =>
        Object.getOwnPropertyNames(controller.prototype)
            .map((name) => controller.prototype[name])
            .filter((handler) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined),
    )
}

describe('endpoint schemas', () => {
    it.each([
        {
            method: 'getRecoveryJobs',
            params: EmptyInputSchema,
            query: GetRecoveryJobsQueryParams,
            response: RecoveryJobsResponseSchema,
        },
        {
            method: 'postPaymentReconciliation',
            params: PaymentParams,
            query: EmptyInputSchema,
            response: RecoveryJobResponseSchema,
        },
        {
            method: 'postPaymentSubmissionRetry',
            params: PaymentParams,
            query: EmptyInputSchema,
            response: RecoveryJobResponseSchema,
        },
        {
            method: 'postWebhookDeliveryRetry',
            params: RecoveryJobParams,
            query: EmptyInputSchema,
            response: RecoveryJobResponseSchema,
        },
    ] as const)(
        'registers the exact empty-body recovery contract for $method',
        ({ method, params, query, response }) => {
            expect(endpointSchemas.get(RecoveryController.prototype[method])).toStrictEqual({
                body: EmptyBodySchema,
                params,
                query,
                headers: HttpHeadersSchema,
                response,
            })
        },
    )

    it.each(['postPaymentReconciliation', 'postPaymentSubmissionRetry', 'postWebhookDeliveryRetry'] as const)(
        'rejects forced financial outcomes through $method',
        (method) => {
            const schema = endpointSchemas.get(RecoveryController.prototype[method])!

            expect(schema.body.safeParse({ status: 'successful' }).success).toBe(false)
            expect(schema.body.safeParse({ amount: 100 }).success).toBe(false)
        },
    )

    it('registers exactly one contract for every route in every application controller', () => {
        const handlers = givenEndpointHandlers()

        expect(handlers.map((handler) => handler.name).sort()).toStrictEqual(
            [...endpointSchemas.keys()].map((handler) => handler.name).sort(),
        )
        for (const handler of handlers) {
            expect(endpointSchemas.has(handler)).toBe(true)
        }
    })

    it('defines Zod schemas for all request fields and every success response', () => {
        for (const schema of endpointSchemas.values()) {
            for (const field of ['body', 'params', 'query', 'headers', 'response'] as const) {
                expect(schema[field]).toBeInstanceOf(z.ZodType)
            }
        }
    })

    it('registers schema validation globally', () => {
        const providers: unknown[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AppModule)
        const interceptors = providers.filter(
            (provider) =>
                provider &&
                typeof provider === 'object' &&
                'provide' in provider &&
                provider.provide === APP_INTERCEPTOR,
        )

        expect(interceptors).toStrictEqual([{ provide: APP_INTERCEPTOR, useClass: SchemaValidationInterceptor }])
    })
})
