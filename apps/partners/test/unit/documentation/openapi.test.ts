import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import {
    givenJsonSchema,
    givenOpenApiOperations,
    givenOpenApiParameters,
    givenOpenApiRequestBody,
    givenOpenApiRoutes,
} from './givenOpenApi'

jest.mock('../../../src/database', () => ({ Database: class {} }))

describe('createOpenApiDocument', () => {
    it.each([
        { serverUrl: undefined, expectedUrl: 'http://localhost:3000/v1' },
        { serverUrl: 'https://partners.example.com/v1', expectedUrl: 'https://partners.example.com/v1' },
    ])('uses OpenAPI 3.1 and the requested server: $expectedUrl', ({ serverUrl, expectedUrl }) => {
        const document = createOpenApiDocument(serverUrl)

        expect(document.openapi).toBe('3.1.0')
        expect(document.servers).toStrictEqual([{ url: expectedUrl }])
    })

    it('documents exactly every current method, unversioned path, operation identifier and credential scope', () => {
        const routes = givenOpenApiOperations()
            .map(({ method, path, operationId, security }) => ({ method, path, operationId, security }))
            .sort((firstRoute, secondRoute) => firstRoute.operationId.localeCompare(secondRoute.operationId))

        expect(routes).toStrictEqual(givenOpenApiRoutes())
    })

    it('defines the separate bearer, partner key and application key schemes', () => {
        expect(createOpenApiDocument().components.securitySchemes).toStrictEqual({
            adminBearer: {
                type: 'http',
                scheme: 'bearer',
                description: 'ADMIN_API_KEY, supplied as Authorization: Bearer <key>.',
            },
            partnerApiKey: {
                type: 'apiKey',
                in: 'header',
                name: 'X-Api-Key',
                description: 'Partner management key. Application keys are rejected.',
            },
            applicationApiKey: {
                type: 'apiKey',
                in: 'header',
                name: 'X-Api-Key',
                description: 'Active application key. Partner management keys are rejected.',
            },
        })
    })

    it('documents raw path and query inputs and requires idempotency only for payment submissions', () => {
        for (const operation of givenOpenApiOperations()) {
            expect(operation.parameters).toStrictEqual(givenOpenApiParameters(operation.path, operation.operationId))
        }
    })

    it('includes the input contract only for routes accepting bodies and leaves provider JSON unrestricted', () => {
        for (const operation of givenOpenApiOperations()) {
            expect(operation.requestBody).toStrictEqual(givenOpenApiRequestBody(operation.operationId))
        }
    })

    it('uses each Zod output contract for status 200 and never advertises a default 201 success', () => {
        const operations = givenOpenApiOperations()
        for (const [handler, schema] of endpointSchemas) {
            const operation = operations.find((operation) => operation.operationId === handler.name)!

            expect(operation.responses[200].content).toStrictEqual({
                'application/json': { schema: givenJsonSchema(schema.response, 'output') },
            })
            expect(operation.responses[200].description).toBe('Success')
            expect(Object.keys(operation.responses).filter((status) => status.startsWith('2'))).toStrictEqual(['200'])
        }
    })

    it('includes the exact no-store response header only where controllers declare it', () => {
        const noStoreOperationIds = [
            'postAdminPartner',
            'postAdminGeneratePartnerApiKey',
            'postPartnerApplication',
            'postPartnerApplicationApiKey',
            'deletePartnerApplicationApiKey',
            'postPartnerApiKey',
            'getUserInfo',
        ]
        for (const operation of givenOpenApiOperations()) {
            expect(operation.responses[200].headers).toStrictEqual(
                noStoreOperationIds.includes(operation.operationId)
                    ? { 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } }
                    : undefined,
            )
        }
    })

    it('rejects a controller route with no endpoint contract', () => {
        const contracts = [...endpointSchemas]
        endpointSchemas.delete(HealthController.prototype.getHealth)

        try {
            expect(() => createOpenApiDocument()).toThrow(new Error('Endpoint schema is not configured: getHealth'))
        } finally {
            endpointSchemas.clear()
            for (const [handler, schema] of contracts) endpointSchemas.set(handler, schema)
        }
    })
})
