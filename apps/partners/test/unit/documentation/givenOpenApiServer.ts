import type { HttpServer } from '@nestjs/common'
import { static as serveStatic } from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export function givenOpenApiServer() {
    const get = jest.fn()
    const use = jest.fn()
    const reply = jest.fn()
    const setHeader = jest.fn()
    const httpServer = { get, use, reply, setHeader } as unknown as HttpServer
    return { httpServer, get, use, reply, setHeader, request: {}, response: {}, next: jest.fn() }
}

export function givenDocumentationSite() {
    const directory = resolve(__dirname, '../../../../partner-docs/build')
    const indexFile = resolve(directory, 'index.html')
    const middleware = jest.fn()
    const createMiddleware = jest.mocked(serveStatic)
    const fileExists = jest.mocked(existsSync)
    createMiddleware.mockReturnValueOnce(middleware)
    return { directory, indexFile, middleware, createMiddleware, fileExists }
}
