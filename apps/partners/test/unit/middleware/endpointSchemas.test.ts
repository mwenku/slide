import { METHOD_METADATA, MODULE_METADATA } from '@nestjs/common/constants'
import { APP_INTERCEPTOR } from '@nestjs/core'
import 'reflect-metadata'
import { z } from 'zod'
import { AppModule } from '../../../src/app.module'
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
