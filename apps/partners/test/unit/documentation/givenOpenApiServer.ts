import { ExpressAdapter } from '@nestjs/platform-express'

export function givenOpenApiServer() {
    const get = jest.fn()
    const reply = jest.fn()
    const httpServer = new ExpressAdapter()
    httpServer.get = get
    httpServer.reply = reply
    return { httpServer, get, reply, response: {} }
}
