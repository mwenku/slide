import { ExpressAdapter } from '@nestjs/platform-express'
import { readFileSync } from 'node:fs'
import { getAbsoluteFSPath } from 'swagger-ui-dist'

export function givenOpenApiServer() {
    const get = jest.fn()
    const reply = jest.fn()
    const setHeader = jest.fn()
    const httpServer = new ExpressAdapter()
    httpServer.get = get
    httpServer.reply = reply
    httpServer.setHeader = setHeader
    return { httpServer, get, reply, setHeader, response: {} }
}

export function givenSwaggerAssets(missingAsset?: string) {
    const directory = '/swagger-ui-dist'
    const stylesheet = 'body { font-family: "Café"; }\n'
    const bundle = 'window.SwaggerUIBundle = "Café";\n'
    const readFile = jest.mocked(readFileSync)
    const getDirectory = jest.mocked(getAbsoluteFSPath)
    getDirectory.mockReturnValueOnce(directory)

    for (const [name, content] of [
        ['swagger-ui.css', stylesheet],
        ['swagger-ui-bundle.js', bundle],
    ]) {
        if (name === missingAsset) {
            readFile.mockImplementationOnce(() => {
                throw new Error(`Missing Swagger asset: ${name}`)
            })
            break
        }
        readFile.mockReturnValueOnce(content)
    }

    return { directory, stylesheet, bundle, readFile, getDirectory }
}
