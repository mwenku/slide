import {
    AdminPartnerParams,
    CreatePartnerApplicationRequest,
    PatchAdminPartnerRequest,
    PatchPartnerApplicationRequest,
    PatchPartnerApplicationWebhookConfigurationRequest,
    createPartnerSchema,
    createPaymentSchema,
} from '@slide/core'
import { z } from 'zod'
import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'

export function givenOpenApiRoutes(includeInternalOperations = true) {
    return [
        ...(includeInternalOperations
            ? [
                  ['post', '/admin/partners', 'postAdminPartner', 'adminBearer'],
                  ['get', '/admin/partners', 'getAdminPartners', 'adminBearer'],
                  ['get', '/admin/partners/{partnerId}', 'getAdminPartner', 'adminBearer'],
                  ['patch', '/admin/partners/{partnerId}', 'patchAdminPartner', 'adminBearer'],
                  ['post', '/admin/partners/{partnerId}/key/generate', 'postAdminGeneratePartnerApiKey', 'adminBearer'],
                  ['get', '/admin/recovery/jobs', 'getRecoveryJobs', 'adminBearer'],
                  ['post', '/admin/payments/{paymentId}/reconcile', 'postPaymentReconciliation', 'adminBearer'],
                  ['post', '/admin/payments/{paymentId}/retry-submission', 'postPaymentSubmissionRetry', 'adminBearer'],
                  ['post', '/admin/webhook-deliveries/{jobId}/retry', 'postWebhookDeliveryRetry', 'adminBearer'],
              ]
            : []),
        ['post', '/apps', 'postPartnerApplication', 'partnerApiKey'],
        ['get', '/apps', 'getPartnerApplications', 'partnerApiKey'],
        ['get', '/apps/{appId}', 'getPartnerApplication', 'partnerApiKey'],
        ['patch', '/apps/{appId}', 'patchPartnerApplication', 'partnerApiKey'],
        ['post', '/apps/{appId}/key/generate', 'postPartnerApplicationApiKey', 'partnerApiKey'],
        ['delete', '/apps/{appId}/key', 'deletePartnerApplicationApiKey', 'partnerApiKey'],
        ['get', '/partner/config', 'getPartnerConfig', 'applicationApiKey'],
        ['patch', '/partner/config', 'patchPartnerConfig', 'applicationApiKey'],
        ['post', '/key/generate', 'postPartnerApiKey', 'applicationApiKey'],
        ['post', '/collections', 'postCollection', 'applicationApiKey'],
        ['post', '/payouts', 'postPayout', 'applicationApiKey'],
        ['get', '/collections', 'getCollections', 'applicationApiKey'],
        ['get', '/collections/{collectionId}', 'getCollection', 'applicationApiKey'],
        ['get', '/payouts', 'getPayouts', 'applicationApiKey'],
        ['get', '/payouts/{payoutId}', 'getPayout', 'applicationApiKey'],
        ['get', '/transactions', 'getTransactions', 'applicationApiKey'],
        ['get', '/transactions/{transactionId}', 'getTransaction', 'applicationApiKey'],
        ...(includeInternalOperations
            ? [
                  ['post', '/webhooks/mtn', 'postMtnProviderCallback', ''],
                  ['post', '/webhooks/airtel/collections', 'postAirtelCollectionProviderCallback', ''],
                  ['post', '/webhooks/airtel/payouts', 'postAirtelPayoutProviderCallback', ''],
              ]
            : []),
        ['get', '/users/{phoneNumber}', 'getUserInfo', 'applicationApiKey'],
        ['get', '/health', 'getHealth', ''],
    ]
        .map(([method, path, operationId, credential]) => ({
            method,
            path,
            operationId,
            security: credential ? [{ [credential]: [] }] : [],
        }))
        .sort((firstRoute, secondRoute) => firstRoute.operationId.localeCompare(secondRoute.operationId))
}

export function givenOpenApiOperations(document = createOpenApiDocument(undefined, true)) {
    return Object.entries(document.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, operation]) => ({ path, method, ...operation })),
    )
}

export function givenOpenApiOperation(operationId: string) {
    return givenOpenApiOperations().find((operation) => operation.operationId === operationId)!
}

export function givenOpenApiEndpointSchema(operationId: string) {
    return [...endpointSchemas].find(([handler]) => handler.name === operationId)![1]
}

export function givenOpenApiRequiredParameterExamples() {
    return givenOpenApiOperations().flatMap((operation) => {
        const schema = givenOpenApiEndpointSchema(operation.operationId)
        return operation.parameters
            .filter((parameter) => parameter.required)
            .map((parameter) => ({
                ...parameter,
                schema: parameter.in === 'path' ? schema.params : schema.headers,
            }))
    })
}

export function givenOpenApiOperationRoutes(document = createOpenApiDocument(undefined, true)) {
    return givenOpenApiOperations(document)
        .map(({ method, path, operationId, security }) => ({ method, path, operationId, security }))
        .sort((firstRoute, secondRoute) => firstRoute.operationId.localeCompare(secondRoute.operationId))
}

export function givenOpenApiPaths(includeInternalOperations = true) {
    return [...new Set(givenOpenApiRoutes(includeInternalOperations).map(({ path }) => path))].sort()
}

export function givenOpenApiTagNames(includeInternalOperations = true) {
    return [
        ...(includeInternalOperations ? ['Administration'] : []),
        'Applications',
        'Application configuration',
        'Payments',
        ...(includeInternalOperations ? ['Provider notifications'] : []),
        'Users',
        'Health',
    ]
}

export function givenJsonSchema(schema: z.ZodType, io: 'input' | 'output') {
    const converted = z.toJSONSchema(schema, { io })
    delete converted.$schema
    return converted
}

export function givenOpenApiParameters(path: string, operationId: string) {
    const pathParameter = path.match(/\{([^}]+)\}/)?.[1]
    const pathExamples: Record<string, string> = {
        partnerId: '10000000-0000-4000-8000-000000000001',
        appId: '20000000-0000-4000-8000-000000000001',
        collectionId: '30000000-0000-4000-8000-000000000001',
        payoutId: '30000000-0000-4000-8000-000000000002',
        transactionId: '40000000-0000-4000-8000-000000000001',
        paymentId: '30000000-0000-4000-8000-000000000001',
        jobId: '50000000-0000-4000-8000-000000000001',
        phoneNumber: '+260961234567',
    }
    const listOperations = [
        'getAdminPartners',
        'getRecoveryJobs',
        'getPartnerApplications',
        'getCollections',
        'getPayouts',
        'getTransactions',
    ]
    return [
        ...(pathParameter
            ? [
                  {
                      name: pathParameter,
                      in: 'path',
                      required: true,
                      schema:
                          pathParameter === 'phoneNumber'
                              ? { type: 'string', pattern: '^\\+?260\\d{9}$' }
                              : givenJsonSchema(AdminPartnerParams.shape.partnerId, 'input'),
                      example: pathExamples[pathParameter],
                  },
              ]
            : []),
        ...(listOperations.includes(operationId)
            ? [
                  {
                      name: 'limit',
                      in: 'query',
                      required: false,
                      schema: { type: 'string', pattern: '^[1-9]\\d*$' },
                      description: 'Decimal integer from 1 to 100. Defaults to 20.',
                  },
                  {
                      name: 'cursor',
                      in: 'query',
                      required: false,
                      schema: { type: 'string', minLength: 1, maxLength: 512 },
                  },
              ]
            : []),
        ...(['postCollection', 'postPayout'].includes(operationId)
            ? [
                  {
                      name: 'idempotency-key',
                      in: 'header',
                      required: true,
                      schema: { type: 'string', pattern: '^[A-Za-z0-9_-]{8,128}$' },
                      example: operationId === 'postCollection' ? 'collection_order_1001' : 'payout_transfer_1001',
                  },
              ]
            : []),
    ]
}

export function givenOpenApiRequestBodyExamples(): Record<string, object> {
    const payment = {
        amount: 1000,
        currency: 'ZMW',
        reference: 'order_1001',
        phoneNumber: '+260961234567',
        operator: 'mtn',
    }
    return {
        postAdminPartner: { name: 'Example partner', email: 'partner@example.com' },
        patchAdminPartner: { name: 'Example partner', email: 'partner@example.com', active: false },
        postPartnerApplication: { name: 'Example application' },
        patchPartnerApplication: { name: 'Example application', active: false },
        patchPartnerConfig: {
            collectionWebhookUrl: 'https://example.com/webhooks/collections',
            payoutWebhookUrl: 'https://example.com/webhooks/payouts',
            webhookSecret: 'example_webhook_secret_do_not_use_in_production',
        },
        postCollection: payment,
        postPayout: { ...payment, reference: 'transfer_1001' },
    }
}

export function givenOpenApiRequestBody(operationId: string) {
    const callbackOperations = [
        'postMtnProviderCallback',
        'postAirtelCollectionProviderCallback',
        'postAirtelPayoutProviderCallback',
    ]
    if (callbackOperations.includes(operationId)) {
        return { required: false, content: { 'application/json': { schema: {} } } }
    }
    const schemas: Record<string, z.ZodType> = {
        postAdminPartner: createPartnerSchema,
        patchAdminPartner: PatchAdminPartnerRequest,
        postPartnerApplication: CreatePartnerApplicationRequest,
        patchPartnerApplication: PatchPartnerApplicationRequest,
        patchPartnerConfig: PatchPartnerApplicationWebhookConfigurationRequest,
        postCollection: createPaymentSchema,
        postPayout: createPaymentSchema,
    }
    const schema = schemas[operationId]
    if (!schema) return undefined
    return {
        required: true,
        content: {
            'application/json': {
                schema: {
                    ...givenJsonSchema(schema, 'input'),
                    examples: [givenOpenApiRequestBodyExamples()[operationId]],
                    ...(operationId.startsWith('patch') ? { minProperties: 1 } : {}),
                },
                example: givenOpenApiRequestBodyExamples()[operationId],
            },
        },
    }
}
