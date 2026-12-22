import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAbsoluteFSPath } from 'swagger-ui-dist'
import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { setupOpenApi } from '../../../src/documentation/setupOpenApi'
import { swaggerPage } from '../../../src/documentation/swaggerPage'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import {
    givenOpenApiOperationRoutes,
    givenOpenApiPaths,
    givenOpenApiRoutes,
    givenOpenApiTagNames,
} from './givenOpenApi'
import { givenOpenApiServer, givenSwaggerAssets } from './givenOpenApiServer'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('@prisma/client', () => ({ Prisma: {} }))
jest.mock('node:fs', () => ({ readFileSync: jest.fn() }))
jest.mock('swagger-ui-dist', () => ({ getAbsoluteFSPath: jest.fn() }))

beforeEach(() => jest.resetAllMocks())

describe('setupOpenApi', () => {
    it('serves only public operations and metadata as JSON at the public versioned URL', () => {
        const { httpServer, get, reply, setHeader, response } = givenOpenApiServer()
        givenSwaggerAssets()

        setupOpenApi(httpServer)
        get.mock.calls[0][1](undefined, response)
        const document: ReturnType<typeof createOpenApiDocument> = reply.mock.calls[0][1]

        expect(get.mock.calls).toStrictEqual([
            ['/v1/openapi.json', expect.any(Function)],
            ['/v1/docs', expect.any(Function)],
            ['/v1/docs/swagger-ui.css', expect.any(Function)],
            ['/v1/docs/swagger-ui-bundle.js', expect.any(Function)],
        ])
        expect(reply.mock.calls).toStrictEqual([[response, createOpenApiDocument('/v1'), 200]])
        expect(setHeader.mock.calls).toStrictEqual([])
        expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
        expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes(false))
        expect(document.tags.map(({ name }) => name)).toStrictEqual(givenOpenApiTagNames(false))
        expect(Object.keys(document.components.securitySchemes)).toStrictEqual(['partnerApiKey', 'applicationApiKey'])
        expect(
            JSON.stringify({ info: document.info, tags: document.tags }).match(/admin|bearer|authorization/gi),
        ).toBeNull()
    })

    it('serves Swagger HTML with only same-origin public specification and asset URLs', () => {
        const { httpServer, get, reply, setHeader, response } = givenOpenApiServer()
        givenSwaggerAssets()

        setupOpenApi(httpServer)
        get.mock.calls[1][1](undefined, response)
        const html: string = reply.mock.calls[0][1]

        expect(setHeader.mock.calls).toStrictEqual([[response, 'Content-Type', 'text/html; charset=utf-8']])
        expect(reply.mock.calls).toStrictEqual([[response, swaggerPage, 200]])
        expect(Array.from(html.matchAll(/(?:href|src)="([^"]*)"/g), (match) => match[1])).toStrictEqual([
            '/v1/docs/swagger-ui.css',
            '/v1/docs/swagger-ui-bundle.js',
        ])
        expect(Array.from(html.matchAll(/\burl:\s*'([^']*)'/g), (match) => match[1])).toStrictEqual([
            '/v1/openapi.json',
        ])
        expect(html.match(/\/admin|https?:\/\//gi)).toBeNull()
    })

    it('loads UTF8 Swagger assets before registration and serves their exact contents, types and cache headers', () => {
        const { httpServer, get, reply, setHeader, response } = givenOpenApiServer()
        const { directory, stylesheet, bundle, readFile, getDirectory } = givenSwaggerAssets()

        setupOpenApi(httpServer)
        get.mock.calls[2][1](undefined, response)
        get.mock.calls[3][1](undefined, response)

        expect(getDirectory.mock.calls).toStrictEqual([[]])
        expect(readFile.mock.calls).toStrictEqual([
            [join(directory, 'swagger-ui.css'), 'utf8'],
            [join(directory, 'swagger-ui-bundle.js'), 'utf8'],
        ])
        expect(readFile.mock.invocationCallOrder[1]).toBeLessThan(get.mock.invocationCallOrder[0])
        expect(setHeader.mock.calls).toStrictEqual([
            [response, 'Content-Type', 'text/css; charset=utf-8'],
            [response, 'Cache-Control', 'public, max-age=3600'],
            [response, 'Content-Type', 'application/javascript; charset=utf-8'],
            [response, 'Cache-Control', 'public, max-age=3600'],
        ])
        expect(reply.mock.calls).toStrictEqual([
            [response, stylesheet, 200],
            [response, bundle, 200],
        ])
    })

    it.each([
        { missingAsset: 'swagger-ui.css', attemptedAssets: ['swagger-ui.css'] },
        { missingAsset: 'swagger-ui-bundle.js', attemptedAssets: ['swagger-ui.css', 'swagger-ui-bundle.js'] },
    ])('does not register routes when $missingAsset is missing', ({ missingAsset, attemptedAssets }) => {
        const { httpServer, get, reply, setHeader } = givenOpenApiServer()
        const { directory, readFile, getDirectory } = givenSwaggerAssets(missingAsset)

        expect(() => setupOpenApi(httpServer)).toThrow(new Error(`Missing Swagger asset: ${missingAsset}`))
        expect(getDirectory.mock.calls).toStrictEqual([[]])
        expect(readFile.mock.calls).toStrictEqual(attemptedAssets.map((name) => [join(directory, name), 'utf8']))
        expect(get.mock.calls).toStrictEqual([])
        expect(reply.mock.calls).toStrictEqual([])
        expect(setHeader.mock.calls).toStrictEqual([])
    })

    it('does not register a URL when an endpoint contract is missing', () => {
        const { httpServer, get, reply, setHeader } = givenOpenApiServer()
        const handler = HealthController.prototype.getHealth
        const schema = endpointSchemas.get(handler)!
        endpointSchemas.delete(handler)

        try {
            expect(() => setupOpenApi(httpServer)).toThrow(new Error('Endpoint schema is not configured: getHealth'))
            expect(get).not.toHaveBeenCalled()
            expect(reply).not.toHaveBeenCalled()
            expect(setHeader).not.toHaveBeenCalled()
            expect(readFileSync).not.toHaveBeenCalled()
            expect(getAbsoluteFSPath).not.toHaveBeenCalled()
        } finally {
            endpointSchemas.set(handler, schema)
        }
    })
})
