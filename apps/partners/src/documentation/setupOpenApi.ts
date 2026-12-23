import type { HttpServer } from '@nestjs/common'
import type { RequestHandler } from 'express'
import { static as serveStatic } from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createOpenApiDocument } from './openapi'

export function setupOpenApi(httpServer: HttpServer) {
    const document = createOpenApiDocument('/v1')
    const directory = resolve(__dirname, '../../../partner-docs/build')
    const documentation = serveStatic(directory, { index: 'index.html', fallthrough: true, dotfiles: 'deny' })
    const serveDocumentation: RequestHandler = (request, response, next) => {
        if (!existsSync(resolve(directory, 'index.html'))) {
            httpServer.reply(response, { message: 'API documentation is temporarily unavailable' }, 503)
            return
        }
        return documentation(request, response, next)
    }

    httpServer.get('/v1/openapi.json', (_request, response) => httpServer.reply(response, document, 200))
    httpServer.use('/v1/docs', serveDocumentation)
}
