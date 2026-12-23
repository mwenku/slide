import { PublicApiDocument } from '../../scripts/documentation'

export function givenPublicDocument(): PublicApiDocument {
    return {
        openapi: '3.1.0',
        info: { title: 'Slide Partners API', version: '0.1.0', description: 'Public application contracts.' },
        servers: [{ url: 'https://api.example.com/v1' }],
        tags: [{ name: 'Applications' }],
        components: {
            securitySchemes: {
                partnerApiKey: {
                    type: 'apiKey',
                    in: 'header',
                    name: 'X-Api-Key',
                    description: 'Partner management key.',
                },
            },
            schemas: { ApiError: { type: 'object', properties: { message: { type: 'string' } } } },
        },
        paths: {
            '/apps/{appId}': {
                patch: {
                    operationId: 'patchPartnerApplication',
                    summary: 'Update an application',
                    description: 'Provide at least one field.',
                    tags: ['Applications'],
                    security: [{ partnerApiKey: [] }],
                    parameters: [
                        { name: 'appId', in: 'path', required: true, schema: { type: 'string' } },
                        { name: 'preview', in: 'query', schema: { type: 'boolean' } },
                        {
                            name: 'X-Request-Id',
                            in: 'header',
                            description: 'Request identifier.',
                            schema: { type: 'string' },
                        },
                    ],
                    requestBody: {
                        required: true,
                        description: 'Application fields.',
                        content: { 'application/json': { schema: {} } },
                    },
                    responses: {
                        '200': {
                            description: 'Success',
                            headers: {
                                'Cache-Control': { description: 'Response caching.', schema: { const: 'no-store' } },
                            },
                            content: { 'application/json': { schema: { type: 'object' } } },
                        },
                        '400': {
                            description: 'Invalid request',
                            content: { 'application/json': { schema: { $ref: '#/components/schemas/ApiError' } } },
                        },
                    },
                },
            },
        },
    }
}

export function givenPrivateDocument(location: string) {
    const document = givenPublicDocument()
    const operation = document.paths['/apps/{appId}'].patch
    if (location === 'path') document.paths['/admin/partners'] = { get: operation }
    if (location === 'encoded path') document.paths['/%61dmin/partners'] = { get: operation }
    if (location === 'top-level tag') document.tags = [{ name: 'Administration' }]
    if (location === 'operation tag') operation.tags = ['Administration']
    if (location === 'operation identifier') operation.operationId = 'getAdminPartners'
    if (location === 'security scheme')
        document.components.securitySchemes.adminBearer = { type: 'http', in: 'header', name: 'Authorization' }
    if (location === 'global security') document.security = [{ adminBearer: [] }]
    if (location === 'operation security') operation.security = [{ adminBearer: [] }]
    if (location === 'schema identifier') document.components.schemas.AdminPartner = { type: 'object' }
    if (location === 'provider path') document.paths['/webhooks/mtn'] = { post: operation }
    if (location === 'encoded provider path') document.paths['/%77ebhooks/mtn'] = { post: operation }
    if (location === 'provider root path') document.paths['/webhooks'] = { post: operation }
    if (location === 'provider identifier path') document.paths['/providers/mtn'] = { post: operation }
    if (location === 'provider top-level tag') document.tags = [{ name: 'Provider notifications' }]
    if (location === 'provider operation tag') operation.tags = ['Provider notifications']
    if (location === 'provider operation identifier') operation.operationId = 'postMtnProviderCallback'
    if (location === 'provider security scheme')
        document.components.securitySchemes.providerBearer = { type: 'http', in: 'header', name: 'Authorization' }
    if (location === 'provider global security') document.security = [{ providerBearer: [] }]
    if (location === 'provider operation security') operation.security = [{ providerBearer: [] }]
    if (location === 'provider schema identifier') document.components.schemas.ProviderCallback = { type: 'object' }
    return document
}

export function givenGuide() {
    return '# Getting started\n\nContact [ONBOARDING_CONTACT].\n\n```dotenv\nSLIDE_BASE_URL="[API_BASE_URL]"\n```\n\nAmounts use numeric kwacha. Contact [ONBOARDING_CONTACT].\n'
}
