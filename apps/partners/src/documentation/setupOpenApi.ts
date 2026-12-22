import type { HttpServer } from '@nestjs/common'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getAbsoluteFSPath } from 'swagger-ui-dist'
import { createOpenApiDocument } from './openapi'
import { swaggerPage } from './swaggerPage'

export function setupOpenApi(httpServer: HttpServer) {
    const document = createOpenApiDocument('/v1')
    const directory = getAbsoluteFSPath()
    const assets = [
        { name: 'swagger-ui.css', contentType: 'text/css; charset=utf-8' },
        { name: 'swagger-ui-bundle.js', contentType: 'application/javascript; charset=utf-8' },
    ].map((asset) => ({ ...asset, content: readFileSync(join(directory, asset.name), 'utf8') }))

    httpServer.get('/v1/openapi.json', (_request, response) => httpServer.reply(response, document, 200))
    httpServer.get('/v1/docs', (_request, response) => {
        httpServer.setHeader(response, 'Content-Type', 'text/html; charset=utf-8')
        return httpServer.reply(response, swaggerPage, 200)
    })
    for (const asset of assets) {
        httpServer.get(`/v1/docs/${asset.name}`, (_request, response) => {
            httpServer.setHeader(response, 'Content-Type', asset.contentType)
            httpServer.setHeader(response, 'Cache-Control', 'public, max-age=3600')
            return httpServer.reply(response, asset.content, 200)
        })
    }
}
