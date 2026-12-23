import { resolve } from 'node:path'
import { createOpenApiDocument } from '../../../partners/src/documentation/openapi'
import {
    givenOpenApiOperationRoutes,
    givenOpenApiPaths,
    givenOpenApiRoutes,
} from '../../../partners/test/unit/documentation/givenOpenApi'

jest.mock('../../../partners/src/database', () => ({ Database: class {} }))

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

async function givenGeneratedApiDocs(serverUrl?: string, error?: Error, documentationApiUrl?: string) {
    const mkdir = jest.fn()
    if (error) mkdir.mockRejectedValueOnce(error)
    else mkdir.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    const writeFile = jest.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    let completeGeneration: () => void = () => {}
    const completion = new Promise<void>((complete) => {
        completeGeneration = complete
    })
    const consoleLog = jest.fn().mockImplementationOnce(() => completeGeneration())
    const consoleError = jest.fn().mockImplementationOnce(() => completeGeneration())
    jest.doMock('node:fs/promises', () => ({ mkdir, writeFile }))
    process.env = {
        ...originalEnvironment,
        API_DOCS_SERVER_URL: serverUrl,
        DOCS_API_URL: documentationApiUrl,
        DOCS_SITE_URL: undefined,
        DOCS_ONBOARDING_CONTACT: undefined,
    }
    console.log = consoleLog
    console.error = consoleError

    await jest.isolateModulesAsync(async () => {
        await import('../../scripts/generateApiDocs')
    })
    await completion

    return { mkdir, writeFile, consoleLog, consoleError }
}

describe('generateApiDocs', () => {
    it.each([
        {
            serverUrl: undefined,
            documentationApiUrl: undefined,
            expectedUrl: 'https://slideapi-partners-staging.up.railway.app/v1',
        },
        {
            serverUrl: undefined,
            documentationApiUrl: 'https://preview.example.com/v1/',
            expectedUrl: 'https://preview.example.com/v1',
        },
        {
            serverUrl: 'https://partners.example.com/v1',
            documentationApiUrl: 'https://preview.example.com/v1',
            expectedUrl: 'https://partners.example.com/v1',
        },
    ])(
        'keeps internal operations only in local ReDoc for server $expectedUrl',
        async ({ serverUrl, documentationApiUrl, expectedUrl }) => {
            const { mkdir, writeFile, consoleLog, consoleError } = await givenGeneratedApiDocs(
                serverUrl,
                undefined,
                documentationApiUrl,
            )
            const directory = resolve(__dirname, '../../.generated/openapi')
            const internalDirectory = resolve(__dirname, '../../.generated/internal')
            const publicDocument = createOpenApiDocument(expectedUrl)

            expect(mkdir.mock.calls).toStrictEqual([
                [directory, { recursive: true }],
                [internalDirectory, { recursive: true }],
            ])
            expect(writeFile.mock.calls).toStrictEqual([
                [resolve(directory, 'openapi.json'), `${JSON.stringify(publicDocument, null, 4)}\n`],
                [resolve(internalDirectory, 'index.html'), expect.any(String)],
            ])
            const generatedDocument = JSON.parse(writeFile.mock.calls[0][1])
            const html = writeFile.mock.calls[1][1] as string
            const localDocument = JSON.parse(
                html.match(
                    /Redoc\.init\((.*), \{ requiredPropsFirst: true \}, document\.getElementById\('redoc'\)\)/,
                )![1],
            )
            expect(generatedDocument.servers).toStrictEqual([{ url: expectedUrl }])
            expect(Object.keys(generatedDocument.paths).sort()).toStrictEqual(givenOpenApiPaths(false))
            expect(givenOpenApiOperationRoutes(generatedDocument)).toStrictEqual(givenOpenApiRoutes(false))
            expect(localDocument).toStrictEqual(createOpenApiDocument(expectedUrl, true))
            expect(Object.keys(localDocument.paths).sort()).toStrictEqual(givenOpenApiPaths())
            expect(givenOpenApiOperationRoutes(localDocument)).toStrictEqual(givenOpenApiRoutes())
            expect(consoleLog.mock.calls).toStrictEqual([[`API documentation generated in ${directory}`]])
            expect(consoleError.mock.calls).toStrictEqual([])
            expect(process.exitCode).toBe(originalExitCode)
        },
    )

    it('reports a filesystem failure without publishing either reference', async () => {
        const error = new Error('Documentation directory is unavailable')
        const { mkdir, writeFile, consoleLog, consoleError } = await givenGeneratedApiDocs(undefined, error)

        expect(mkdir.mock.calls).toStrictEqual([[resolve(__dirname, '../../.generated/openapi'), { recursive: true }]])
        expect(writeFile.mock.calls).toStrictEqual([])
        expect(consoleLog.mock.calls).toStrictEqual([])
        expect(consoleError.mock.calls).toStrictEqual([[error]])
        expect(process.exitCode).toBe(1)
    })
})
