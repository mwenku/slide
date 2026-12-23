import { static as serveStatic } from 'express'
import { existsSync } from 'node:fs'
import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { setupOpenApi } from '../../../src/documentation/setupOpenApi'
import { HealthController } from '../../../src/handlers/health/getHealth'
import { endpointSchemas } from '../../../src/middleware/endpointSchemas'
import {
    givenOpenApiOperationRoutes,
    givenOpenApiPaths,
    givenOpenApiRoutes,
    givenOpenApiTagNames,
} from './givenOpenApi'
import { givenDocumentationSite, givenOpenApiServer } from './givenOpenApiServer'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('@prisma/client', () => ({ Prisma: {} }))
jest.mock('node:fs', () => ({ existsSync: jest.fn() }))
jest.mock('express', () => ({ static: jest.fn() }))

beforeEach(() => jest.resetAllMocks())

describe('setupOpenApi', () => {
    it('serves only public operations and metadata as JSON at the public versioned URL', () => {
        const { httpServer, get, use, reply, setHeader, request, response, next } = givenOpenApiServer()
        const { middleware, fileExists } = givenDocumentationSite()

        setupOpenApi(httpServer)
        get.mock.calls[0][1](request, response)
        const document: ReturnType<typeof createOpenApiDocument> = reply.mock.calls[0][1]

        expect(get.mock.calls).toStrictEqual([['/v1/openapi.json', expect.any(Function)]])
        expect(use.mock.calls).toStrictEqual([['/v1/docs', expect.any(Function)]])
        expect(reply.mock.calls).toStrictEqual([[response, createOpenApiDocument('/v1'), 200]])
        expect(setHeader.mock.calls).toStrictEqual([])
        expect(document.servers).toStrictEqual([{ url: '/v1' }])
        expect(Object.keys(document.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
        expect(givenOpenApiOperationRoutes(document)).toStrictEqual(givenOpenApiRoutes(false))
        expect(document.tags.map(({ name }) => name)).toStrictEqual(givenOpenApiTagNames(false))
        expect(Object.keys(document.components.securitySchemes)).toStrictEqual(['partnerApiKey', 'applicationApiKey'])
        expect(
            JSON.stringify({ info: document.info, tags: document.tags }).match(
                /admin|bearer|authorization|provider callback|provider notifications/gi,
            ),
        ).toBeNull()
        expect(fileExists.mock.calls).toStrictEqual([])
        expect(middleware.mock.calls).toStrictEqual([])
        expect(next.mock.calls).toStrictEqual([])
    })

    it('mounts the Docusaurus directory with exact static options and forwards available requests unchanged', () => {
        const { httpServer, use, reply, setHeader, request, response, next } = givenOpenApiServer()
        const { directory, indexFile, middleware, createMiddleware, fileExists } = givenDocumentationSite()
        fileExists.mockReturnValueOnce(true)
        middleware.mockReturnValueOnce(response)

        setupOpenApi(httpServer)
        expect(fileExists.mock.calls).toStrictEqual([])
        expect(use.mock.calls[0][1](request, response, next)).toBe(response)

        expect(createMiddleware.mock.calls).toStrictEqual([
            [directory, { index: 'index.html', fallthrough: true, dotfiles: 'deny' }],
        ])
        expect(fileExists.mock.calls).toStrictEqual([[indexFile]])
        expect(middleware.mock.calls).toStrictEqual([[request, response, next]])
        expect(middleware.mock.calls[0][0]).toBe(request)
        expect(middleware.mock.calls[0][1]).toBe(response)
        expect(middleware.mock.calls[0][2]).toBe(next)
        expect(reply.mock.calls).toStrictEqual([])
        expect(setHeader.mock.calls).toStrictEqual([])
        expect(next.mock.calls).toStrictEqual([])
    })

    it('returns exactly 503 without calling static middleware or next when the bundle is missing', () => {
        const { httpServer, use, reply, setHeader, request, response, next } = givenOpenApiServer()
        const { indexFile, middleware, fileExists } = givenDocumentationSite()
        fileExists.mockReturnValueOnce(false)

        setupOpenApi(httpServer)

        expect(use.mock.calls[0][1](request, response, next)).toBeUndefined()
        expect(fileExists.mock.calls).toStrictEqual([[indexFile]])
        expect(reply.mock.calls).toStrictEqual([
            [response, { message: 'API documentation is temporarily unavailable' }, 503],
        ])
        expect(middleware.mock.calls).toStrictEqual([])
        expect(setHeader.mock.calls).toStrictEqual([])
        expect(next.mock.calls).toStrictEqual([])
    })

    it('rechecks bundle availability for every request without recreating the static middleware', () => {
        const { httpServer, use, reply, request, response, next } = givenOpenApiServer()
        const { indexFile, middleware, createMiddleware, fileExists } = givenDocumentationSite()
        setupOpenApi(httpServer)

        for (const available of [false, true, false]) {
            fileExists.mockReturnValueOnce(available)
            use.mock.calls[0][1](request, response, next)
        }

        expect(createMiddleware).toHaveBeenCalledTimes(1)
        expect(fileExists.mock.calls).toStrictEqual([[indexFile], [indexFile], [indexFile]])
        expect(middleware.mock.calls).toStrictEqual([[request, response, next]])
        expect(reply.mock.calls).toStrictEqual([
            [response, { message: 'API documentation is temporarily unavailable' }, 503],
            [response, { message: 'API documentation is temporarily unavailable' }, 503],
        ])
        expect(next.mock.calls).toStrictEqual([])
    })

    it('fails before middleware construction or route registration when an endpoint contract is missing', () => {
        const { httpServer, get, use, reply, setHeader } = givenOpenApiServer()
        const handler = HealthController.prototype.getHealth
        const schema = endpointSchemas.get(handler)!
        endpointSchemas.delete(handler)

        try {
            expect(() => setupOpenApi(httpServer)).toThrow(new Error('Endpoint schema is not configured: getHealth'))
            expect(get.mock.calls).toStrictEqual([])
            expect(use.mock.calls).toStrictEqual([])
            expect(reply.mock.calls).toStrictEqual([])
            expect(setHeader.mock.calls).toStrictEqual([])
            expect(serveStatic).not.toHaveBeenCalled()
            expect(existsSync).not.toHaveBeenCalled()
        } finally {
            endpointSchemas.set(handler, schema)
        }
    })
})
