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

export function givenOpenApiRoutes(includeAdministration = true) {
    return [
        ...(includeAdministration
            ? [
                  ['post', '/admin/partners', 'postAdminPartner', 'adminBearer'],
                  ['get', '/admin/partners', 'getAdminPartners', 'adminBearer'],
                  ['get', '/admin/partners/{partnerId}', 'getAdminPartner', 'adminBearer'],
                  ['patch', '/admin/partners/{partnerId}', 'patchAdminPartner', 'adminBearer'],
                  ['post', '/admin/partners/{partnerId}/key/generate', 'postAdminGeneratePartnerApiKey', 'adminBearer'],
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
        ['post', '/webhooks/mtn', 'postMtnProviderCallback', ''],
        ['post', '/webhooks/airtel/collections', 'postAirtelCollectionProviderCallback', ''],
        ['post', '/webhooks/airtel/payouts', 'postAirtelPayoutProviderCallback', ''],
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

export function givenOpenApiOperationRoutes(document = createOpenApiDocument(undefined, true)) {
    return givenOpenApiOperations(document)
        .map(({ method, path, operationId, security }) => ({ method, path, operationId, security }))
        .sort((firstRoute, secondRoute) => firstRoute.operationId.localeCompare(secondRoute.operationId))
}

export function givenOpenApiPaths(includeAdministration = true) {
    return [...new Set(givenOpenApiRoutes(includeAdministration).map(({ path }) => path))].sort()
}

export function givenOpenApiTagNames(includeAdministration = true) {
    return [
        ...(includeAdministration ? ['Administration'] : []),
        'Applications',
        'Application configuration',
        'Payments',
        'Provider notifications',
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
    const listOperations = [
        'getAdminPartners',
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
                  },
              ]
            : []),
    ]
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
                    ...(operationId.startsWith('patch') ? { minProperties: 1 } : {}),
                },
            },
        },
    }
}
