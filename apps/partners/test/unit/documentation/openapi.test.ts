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

    it('defaults to the public document with internal operations explicitly disabled', () => {
        expect(createOpenApiDocument()).toStrictEqual(createOpenApiDocument(undefined, false))
    })

    it.each([undefined, false])(
        'excludes the nine administration and three provider callback operations for public option %p',
        (includeInternalOperations) => {
            const document = createOpenApiDocument(undefined, includeInternalOperations)

            expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
            expect(Object.keys(document.paths)).toHaveLength(14)
            expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes(false))
            expect(givenOpenApiOperationRoutes(document)).toHaveLength(19)
        },
    )

    it('documents every current method, unversioned path, operation identifier and credential scope locally', () => {
        const document = createOpenApiDocument(undefined, true)

        expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths())
        expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes())
        expect(givenOpenApiOperationRoutes(document)).toHaveLength(31)
    })

    it.each([false, true])('documents exactly the tags for internal option %p', (includeInternalOperations) => {
        const document = createOpenApiDocument(undefined, includeInternalOperations)

        expect(document.tags.map(({ name }) => name)).toStrictEqual(givenOpenApiTagNames(includeInternalOperations))
    })

    it('excludes administration and provider callback metadata from public information and tags', () => {
        const document = createOpenApiDocument()

        expect(
            JSON.stringify({ info: document.info, tags: document.tags }).match(
                /admin|bearer|authorization|provider callback|provider notifications/gi,
            ),
        ).toBeNull()
    })

    it.each([
        {
            includeInternalOperations: false,
            description:
                'Create applications, collect payments, send payouts, and look up mobile money customers. Send your partner key to manage applications and an application key for payments, balances, webhook settings, and customer lookup. Both keys use X-Api-Key. All public amounts, balances, and fees are kwacha numbers with at most two decimal places, never monetary strings: 10.50 represents ZMW 10.50. The currency code remains ZMW. Each application has its own funds and payment records. Fees currently default to zero. A 200 payment response confirms acceptance, not settlement: read its status or receive a verified webhook. Use the same idempotency key when retrying unchanged payment instructions.',
        },
        {
            includeInternalOperations: true,
            description:
                'Internal reference for administration, provider callbacks, and partner integrations. Administrative endpoints require a bearer credential. Create applications, collect payments, send payouts, and look up mobile money customers. Send your partner key to manage applications and an application key for payments, balances, webhook settings, and customer lookup. Both keys use X-Api-Key. All public amounts, balances, and fees are kwacha numbers with at most two decimal places, never monetary strings: 10.50 represents ZMW 10.50. The currency code remains ZMW. Each application has its own funds and payment records. Fees currently default to zero. A 200 payment response confirms acceptance, not settlement: read its status or receive a verified webhook. Use the same idempotency key when retrying unchanged payment instructions.',
        },
    ])(
        'documents the exact information for internal option $includeInternalOperations',
        ({ includeInternalOperations, description }) => {
            expect(createOpenApiDocument(undefined, includeInternalOperations).info).toStrictEqual({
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

    it.each(['/collections', '/payouts'])('explains the partner payment contract for %s', (path) => {
        expect(createOpenApiDocument().paths[path].post.description).toBe(
            'Amounts are positive kwacha numbers with at most two decimal places: 10.50 means ZMW 10.50. Responses, transactions, and outgoing webhooks also use numeric kwacha values. Monetary strings and fractions smaller than one ngwee are rejected. Reuse the Idempotency-Key for identical instructions; different instructions return 409. A 200 response records acceptance, not final settlement. Fees are quoted per application and charged only on success. Payouts reserve principal and fee from the application balance. An unavailable operator returns 503.',
        )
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
            'getRecoveryJobs',
            'postPaymentReconciliation',
            'postPaymentSubmissionRetry',
            'postWebhookDeliveryRetry',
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
