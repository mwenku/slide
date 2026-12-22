import { resolve } from 'node:path'
import { createOpenApiDocument } from '../../../src/documentation/openapi'
import { givenOpenApiOperationRoutes, givenOpenApiPaths, givenOpenApiRoutes } from './givenOpenApi'

jest.mock('../../../src/database', () => ({ Database: class {} }))

const originalEnvironment = process.env
const originalConsoleLog = console.log
const originalConsoleError = console.error
const originalExitCode = process.exitCode

afterEach(() => {
    process.env = originalEnvironment
    console.log = originalConsoleLog
    console.error = originalConsoleError
    process.exitCode = originalExitCode
})

async function givenGeneratedApiDocs(serverUrl?: string) {
    const mkdir = jest.fn().mockResolvedValueOnce(undefined)
    const writeFile = jest.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    const consoleLog = jest.fn()
    const consoleError = jest.fn()
    jest.doMock('node:fs/promises', () => ({ mkdir, writeFile }))
    process.env = { ...originalEnvironment, API_DOCS_SERVER_URL: serverUrl }
    console.log = consoleLog
    console.error = consoleError

    await jest.isolateModulesAsync(async () => {
        await import('../../../scripts/generateApiDocs')
    })

    return { mkdir, writeFile, consoleLog, consoleError }
}

describe('generateApiDocs', () => {
    it.each([
        { serverUrl: undefined, expectedUrl: 'http://localhost:3000/v1' },
        { serverUrl: 'https://partners.example.com/v1', expectedUrl: 'https://partners.example.com/v1' },
    ])('keeps administration only in local ReDoc for server $expectedUrl', async ({ serverUrl, expectedUrl }) => {
        const { mkdir, writeFile, consoleLog, consoleError } = await givenGeneratedApiDocs(serverUrl)
        const directory = resolve(__dirname, '../../../docs/generated')
        const publicDocument = createOpenApiDocument(serverUrl)

        expect(mkdir.mock.calls).toStrictEqual([[directory, { recursive: true }]])
        expect(writeFile.mock.calls).toStrictEqual([
            [resolve(directory, 'openapi.json'), `${JSON.stringify(publicDocument, null, 4)}\n`],
            [resolve(directory, 'index.html'), expect.any(String)],
        ])
        const generatedDocument = JSON.parse(writeFile.mock.calls[0][1])
        const html = writeFile.mock.calls[1][1] as string
        const localDocument = JSON.parse(
            html.match(/Redoc\.init\((.*), \{ requiredPropsFirst: true \}, document\.getElementById\('redoc'\)\)/)![1],
        )
        expect(generatedDocument.servers).toStrictEqual([{ url: expectedUrl }])
        expect(Object.keys(generatedDocument.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
        expect(givenOpenApiOperationRoutes(generatedDocument)).toStrictEqual(givenOpenApiRoutes(false))
        expect(localDocument).toStrictEqual(createOpenApiDocument(serverUrl, true))
        expect(Object.keys(localDocument.paths).sort()).toStrictEqual(givenOpenApiPaths())
        expect(givenOpenApiOperationRoutes(localDocument)).toStrictEqual(givenOpenApiRoutes())
        expect(consoleLog.mock.calls).toStrictEqual([[`API documentation generated in ${directory}`]])
        expect(consoleError.mock.calls).toStrictEqual([])
        expect(process.exitCode).toBe(originalExitCode)
    })
})
