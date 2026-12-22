import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import {
    givenJsonSchema,
    givenOpenApiOperationRoutes,
    givenOpenApiOperations,
    givenOpenApiParameters,
    givenOpenApiPaths,
    givenOpenApiRequestBody,
    givenOpenApiRoutes,
    givenOpenApiTagNames,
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

    it('defaults to the public document with administration explicitly disabled', () => {
        expect(createOpenApiDocument()).toStrictEqual(createOpenApiDocument(undefined, false))
    })

    it.each([undefined, false])(
        'excludes exactly the five administration operations for public option %p',
        (includeAdministration) => {
            const document = createOpenApiDocument(undefined, includeAdministration)

            expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
            expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes(false))
        },
    )

    it('documents every current method, unversioned path, operation identifier and credential scope locally', () => {
        const document = createOpenApiDocument(undefined, true)

        expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths())
        expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes())
    })

    it.each([false, true])('documents exactly the tags for administration option %p', (includeAdministration) => {
        const document = createOpenApiDocument(undefined, includeAdministration)

        expect(document.tags.map(({ name }) => name)).toStrictEqual(givenOpenApiTagNames(includeAdministration))
    })

    it('excludes administrative authentication from all public information and tag metadata', () => {
        const document = createOpenApiDocument()

        expect(
            JSON.stringify({ info: document.info, tags: document.tags }).match(/admin|bearer|authorization/gi),
        ).toBeNull()
    })

    it.each([
        {
            includeAdministration: false,
            description:
                'Applications, collections, payouts, transactions, and account-holder lookup. Partner and application keys use X-Api-Key with separate scopes. Requests and responses follow the runtime Zod contracts. Custom validation refinements remain authoritative. Lists use an opaque cursor and omit it on the last page. API keys are returned only when issued; store them securely. Payment and provider-notification adapters are currently unavailable, so new payment submissions and incoming notifications return 503.',
        },
        {
            includeAdministration: true,
            description:
                'Partner administration, applications, collections, payouts, transactions, and account-holder lookup. Administrative requests use a bearer credential; partner and application keys use X-Api-Key with separate scopes. Requests and responses follow the runtime Zod contracts. Custom validation refinements remain authoritative. Lists use an opaque cursor and omit it on the last page. API keys are returned only when issued; store them securely. Payment and provider-notification adapters are currently unavailable, so new payment submissions and incoming notifications return 503.',
        },
    ])(
        'documents the exact information for administration option $includeAdministration',
        ({ includeAdministration, description }) => {
            expect(createOpenApiDocument(undefined, includeAdministration).info).toStrictEqual({
                title: 'Slide Partners API',
                version: '0.1.0',
                description,
            })
        },
    )

    it('publishes only the unchanged partner and application key schemes and shared schemas', () => {
        const document = createOpenApiDocument()
        const localDocument = createOpenApiDocument(undefined, true)
        const { partnerApiKey, applicationApiKey } = localDocument.components.securitySchemes

        expect(Object.keys(document.components.securitySchemes)).toStrictEqual(['partnerApiKey', 'applicationApiKey'])
        expect(document.components).toStrictEqual({
            securitySchemes: { partnerApiKey, applicationApiKey },
            schemas: localDocument.components.schemas,
        })
    })

    it('defines the separate bearer, partner key and application key schemes', () => {
        expect(createOpenApiDocument(undefined, true).components.securitySchemes).toStrictEqual({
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
