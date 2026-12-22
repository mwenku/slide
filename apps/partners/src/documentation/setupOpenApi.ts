import type { HttpServer } from '@nestjs/common'
import { createOpenApiDocument } from './openapi'

export function setupOpenApi(httpServer: HttpServer) {
    const document = createOpenApiDocument('/v1')
    httpServer.get('/v1/openapi.json', (_request, response) => httpServer.reply(response, document, 200))
}
