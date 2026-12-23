import { RequestMethod } from '@nestjs/common'
import {
    GUARDS_METADATA,
    HEADERS_METADATA,
    HTTP_CODE_METADATA,
    METHOD_METADATA,
    MODULE_METADATA,
    PATH_METADATA,
} from '@nestjs/common/constants'
import { ApiErrorResponseSchema, EmptyBodySchema, HttpHeadersSchema } from '@slide/core'
import 'reflect-metadata'
import { z } from 'zod'
import { AppModule } from '../app.module'
import { AdminGuard, ApplicationGuard, PartnerGuard } from '../auth'
import { endpointSchemas } from '../middleware/endpointSchemas'

const summaries: Record<string, string> = {
    getRecoveryJobs: 'List dead background jobs for developer recovery',
    postPaymentReconciliation: 'Queue a status enquiry for an unresolved submitted payment',
    postPaymentSubmissionRetry: 'Resume an unresolved payment that has never been submitted',
    postWebhookDeliveryRetry: 'Retry a dead partner webhook delivery',
    postAdminPartner: 'Create a partner and its management key',
    getAdminPartners: 'List partners',
    getAdminPartner: 'Get a partner',
    patchAdminPartner: 'Update a partner',
    postAdminGeneratePartnerApiKey: 'Rotate a partner management key',
    postPartnerApplication: 'Create an application and its key',
    getPartnerApplications: 'List applications',
    getPartnerApplication: 'Get an application',
    patchPartnerApplication: 'Update an application',
    postPartnerApplicationApiKey: 'Rotate an application key',
    deletePartnerApplicationApiKey: 'Revoke application keys',
    getPartnerConfig: 'Get application configuration',
    patchPartnerConfig: 'Update application webhook configuration',
    postPartnerApiKey: 'Rotate the current application key',
    postCollection: 'Submit a collection',
    postPayout: 'Submit a payout',
    getCollections: 'List collections',
    getCollection: 'Get a collection',
    getPayouts: 'List payouts',
    getPayout: 'Get a payout',
    getTransactions: 'List transactions',
    getTransaction: 'Get a transaction',
    postMtnProviderCallback: 'Receive an MTN provider callback',
    postAirtelCollectionProviderCallback: 'Receive an Airtel collection callback',
    postAirtelPayoutProviderCallback: 'Receive an Airtel payout callback',
    getUserInfo: 'Look up a supported mobile money account holder',
    getHealth: 'Check service health',
}

const controllerTags: Record<string, string> = {
    RecoveryController: 'Administration',
    AdminController: 'Administration',
    PartnerApplicationsController: 'Applications',
    PartnerController: 'Application configuration',
    PaymentController: 'Payments',
    ProviderWebhookController: 'Provider notifications',
    UsersController: 'Users',
    HealthController: 'Health',
}

const tagDescriptions: Record<string, string> = {
    Administration: 'Create and manage partners using the administrative bearer credential.',
    Applications: 'Manage applications and their credentials using a partner management key.',
    'Application configuration': 'Read configuration, configure webhooks, and rotate the current application key.',
    Payments: 'Submit and query collections, payouts, and transaction records with an application key.',
    'Provider notifications':
        'Receive provider callback hints and verify their outcome through authenticated, product-specific status enquiries.',
    Users: 'Look up supported MTN and Airtel account holders using an application key.',
    Health: 'Check whether the service is responding.',
}

const paymentRequestExample = {
    amount: 1000,
    currency: 'ZMW',
    reference: 'order_1001',
    phoneNumber: '+260961234567',
    operator: 'mtn',
}

const requestBodyExamples: Record<string, object> = {
    postAdminPartner: { name: 'Example partner', email: 'partner@example.com' },
    patchAdminPartner: { name: 'Example partner', email: 'partner@example.com', active: false },
    postPartnerApplication: { name: 'Example application' },
    patchPartnerApplication: { name: 'Example application', active: false },
    patchPartnerConfig: {
        collectionWebhookUrl: 'https://example.com/webhooks/collections',
        payoutWebhookUrl: 'https://example.com/webhooks/payouts',
        webhookSecret: 'example_webhook_secret_do_not_use_in_production',
    },
    postCollection: paymentRequestExample,
    postPayout: { ...paymentRequestExample, reference: 'transfer_1001' },
}

const pathParameterExamples: Record<string, string> = {
    partnerId: '10000000-0000-4000-8000-000000000001',
    appId: '20000000-0000-4000-8000-000000000001',
    collectionId: '30000000-0000-4000-8000-000000000001',
    payoutId: '30000000-0000-4000-8000-000000000002',
    transactionId: '40000000-0000-4000-8000-000000000001',
    paymentId: '30000000-0000-4000-8000-000000000001',
    jobId: '50000000-0000-4000-8000-000000000001',
    phoneNumber: '+260961234567',
}

const headerParameterExamples: Record<string, Record<string, string>> = {
    postCollection: { 'idempotency-key': 'collection_order_1001' },
    postPayout: { 'idempotency-key': 'payout_transfer_1001' },
}

function jsonSchema(schema: z.ZodType, io: 'input' | 'output') {
    const converted = z.toJSONSchema(schema, { io })
    delete converted.$schema
    return converted
}

function parameters(schema: z.ZodType, location: 'path' | 'query' | 'header', examples: Record<string, string> = {}) {
    if (schema === HttpHeadersSchema) return []
    if (!(schema instanceof z.ZodObject)) throw new Error(`Expected an object schema for ${location} parameters`)
    return Object.entries(schema.shape as Record<string, z.ZodType>).map(([name, property]) => ({
        name,
        in: location,
        required: location === 'path' || !property.safeParse(undefined).success,
        schema: jsonSchema(property, 'input'),
        ...(examples[name] !== undefined ? { example: examples[name] } : {}),
        ...(name === 'limit' ? { description: 'Decimal integer from 1 to 100. Defaults to 20.' } : {}),
    }))
}

function security(controller: Function, handler: Function) {
    const guards: Function[] = [
        ...(Reflect.getMetadata(GUARDS_METADATA, controller) ?? []),
        ...(Reflect.getMetadata(GUARDS_METADATA, handler) ?? []),
    ]
    return guards.map((guard) => {
        if (guard === AdminGuard) return { adminBearer: [] as string[] }
        if (guard === PartnerGuard) return { partnerApiKey: [] as string[] }
        if (guard === ApplicationGuard) return { applicationApiKey: [] as string[] }
        throw new Error(`Undocumented authentication guard: ${guard.name}`)
    })
}

function operation(controller: Function, handler: Function, method: string) {
    const schema = endpointSchemas.get(handler)
    if (!schema) throw new Error(`Endpoint schema is not configured: ${handler.name}`)
    const summary = summaries[handler.name]
    if (!summary) throw new Error(`Endpoint documentation is not configured: ${handler.name}`)
    const authentication = security(controller, handler)
    const statusCode = Reflect.getMetadata(HTTP_CODE_METADATA, handler) ?? (method === 'post' ? 201 : 200)
    const responseHeaders: { name: string; value: string }[] = Reflect.getMetadata(HEADERS_METADATA, handler) ?? []
    const responses: Record<string, { description: string; content: object; headers?: object }> = {
        [statusCode]: {
            description: 'Success',
            content: { 'application/json': { schema: jsonSchema(schema.response, 'output') } },
            ...(responseHeaders.length
                ? {
                      headers: Object.fromEntries(
                          responseHeaders.map(({ name, value }) => [
                              name,
                              { schema: { type: 'string', const: value } },
                          ]),
                      ),
                  }
                : {}),
        },
    }
    const errors: Record<string, string> = {
        400: 'Invalid request or validation failure',
        413: 'Payload too large',
        415: 'Unsupported media type',
        500: 'Internal error',
    }
    if (authentication.length) {
        errors[401] = 'Missing, invalid, or inactive credentials'
        errors[503] = 'Required service configuration is unavailable'
    }
    if (authentication.some((requirement) => 'partnerApiKey' in requirement || 'applicationApiKey' in requirement)) {
        errors[403] = 'Credential scope or ownership is not permitted'
    }
    if (
        Object.keys(jsonSchema(schema.params, 'input').properties ?? {}).length ||
        method === 'patch' ||
        handler.name === 'postPartnerApplication' ||
        handler.name === 'getPartnerConfig' ||
        handler.name === 'postPartnerApiKey'
    ) {
        errors[404] = 'Resource not found'
    }
    if (handler.name === 'postAdminGeneratePartnerApiKey') errors[403] = 'Inactive partner'
    if (
        (method === 'post' && handler.name !== 'postAdminPartner') ||
        handler.name === 'patchPartnerApplication' ||
        handler.name === 'patchPartnerConfig' ||
        method === 'delete'
    ) {
        errors[409] = 'Conflicting request or concurrent change'
    }
    if (schema.rawBody) errors[503] = 'Payment provider is not configured'
    for (const [status, description] of Object.entries(errors)) {
        responses[status] = {
            description,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
        }
    }
    const body = jsonSchema(schema.rawBody ? z.unknown() : schema.body, 'input')
    const bodyExample = requestBodyExamples[handler.name]
    if (bodyExample) body.examples = [bodyExample]
    if (method === 'patch') body.minProperties = 1
    return {
        operationId: handler.name,
        summary,
        tags: [controllerTags[controller.name] ?? controller.name],
        security: authentication,
        parameters: [
            ...parameters(schema.params, 'path', pathParameterExamples),
            ...parameters(schema.query, 'query'),
            ...parameters(schema.headers, 'header', headerParameterExamples[handler.name]),
        ],
        ...(schema.body !== EmptyBodySchema
            ? {
                  requestBody: {
                      required: !schema.body.safeParse(undefined).success,
                      content: {
                          'application/json': {
                              schema: body,
                              ...(bodyExample ? { example: bodyExample } : {}),
                          },
                      },
                  },
              }
            : {}),
        ...(schema.rawBody
            ? {
                  description:
                      'Provider callbacks are hints only. The configured adapter verifies the known payment through an authenticated status enquiry before updating balances. An unavailable operator returns 503.',
              }
            : {}),
        ...(handler.name === 'postCollection' || handler.name === 'postPayout'
            ? {
                  description:
                      'Amounts are positive kwacha numbers with at most two decimal places: 10.50 means ZMW 10.50. Responses, transactions, and outgoing webhooks also use numeric kwacha values. Monetary strings and fractions smaller than one ngwee are rejected. Reuse the Idempotency-Key for identical instructions; different instructions return 409. A 200 response records acceptance, not final settlement. Fees are quoted per application and charged only on success. Payouts reserve principal and fee from the application balance. An unavailable operator returns 503.',
              }
            : {}),
        ...(handler.name === 'getUserInfo'
            ? {
                  description:
                      'Accepts Zambian MTN numbers beginning with 26076 or 26096 and Airtel numbers beginning with 26057, 26077, or 26097, with an optional leading +. Other prefixes return 400. Requires configured lookup credentials for the selected operator.',
              }
            : {}),
        ...(handler.name === 'patchPartnerConfig'
            ? {
                  description:
                      'Provide at least one field. webhookUrl configures both event destinations; use it separately from collectionWebhookUrl and payoutWebhookUrl. URLs require public HTTPS destinations without credentials or fragments; null clears a URL. Configuring a URL requires a new or stored secret. webhookSecret is write-only. Balances and configured fees are kwacha numbers and belong to this application; monetary strings are not returned.',
              }
            : {}),
        responses,
    }
}

export function createOpenApiDocument(serverUrl = 'http://localhost:3000/v1', includeInternalOperations = false) {
    const paths: Record<string, Record<string, ReturnType<typeof operation>>> = {}
    const controllers: Function[] = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AppModule)
    for (const controller of controllers) {
        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
            const handler = controller.prototype[name]
            const requestMethod: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, handler)
            if (requestMethod === undefined) continue
            const method = RequestMethod[requestMethod].toLowerCase()
            const documentedOperation = operation(controller, handler, method)
            if (
                !includeInternalOperations &&
                (documentedOperation.security.some((requirement) => 'adminBearer' in requirement) ||
                    controllerTags[controller.name] === 'Provider notifications')
            ) {
                continue
            }
            const route = [Reflect.getMetadata(PATH_METADATA, controller), Reflect.getMetadata(PATH_METADATA, handler)]
                .join('/')
                .split('/')
                .filter(Boolean)
                .join('/')
                .replace(/:([A-Za-z0-9_]+)/g, '{$1}')
            const path = `/${route}`
            paths[path] ??= {}
            if (paths[path][method]) throw new Error(`Duplicate API route: ${method.toUpperCase()} ${path}`)
            paths[path][method] = documentedOperation
        }
    }
    return {
        openapi: '3.1.0',
        info: {
            title: 'Slide Partners API',
            version: '0.1.0',
            description: `${includeInternalOperations ? 'Internal reference for administration, provider callbacks, and partner integrations. Administrative endpoints require a bearer credential. ' : ''}Create applications, collect payments, send payouts, and look up mobile money customers. Send your partner key to manage applications and an application key for payments, balances, webhook settings, and customer lookup. Both keys use X-Api-Key. All public amounts, balances, and fees are kwacha numbers with at most two decimal places, never monetary strings: 10.50 represents ZMW 10.50. The currency code remains ZMW. Each application has its own funds and payment records. Fees currently default to zero. A 200 payment response confirms acceptance, not settlement: read its status or receive a verified webhook. Use the same idempotency key when retrying unchanged payment instructions.`,
        },
        servers: [{ url: serverUrl }],
        tags: [...new Set(Object.values(controllerTags))]
            .filter(
                (name) => includeInternalOperations || (name !== 'Administration' && name !== 'Provider notifications'),
            )
            .map((name) => ({ name, description: tagDescriptions[name] })),
        paths,
        components: {
            securitySchemes: {
                ...(includeInternalOperations
                    ? {
                          adminBearer: {
                              type: 'http',
                              scheme: 'bearer',
                              description: 'ADMIN_API_KEY, supplied as Authorization: Bearer <key>.',
                          },
                      }
                    : {}),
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
            },
            schemas: { ApiError: jsonSchema(ApiErrorResponseSchema, 'output') },
        },
    }
}
