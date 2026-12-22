import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { createOpenApiDocument } from '../src/documentation/openapi'

async function generateApiDocs() {
    const directory = resolve(__dirname, '../docs/generated')
    const document = createOpenApiDocument(process.env.API_DOCS_SERVER_URL)
    const redocDocument = createOpenApiDocument(process.env.API_DOCS_SERVER_URL, true)
    await mkdir(directory, { recursive: true })
    await writeFile(resolve(directory, 'openapi.json'), `${JSON.stringify(document, null, 4)}\n`)
    await writeFile(
        resolve(directory, 'index.html'),
        `<!doctype html>
<html lang="en">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Slide Partners API</title>
        <style>body { margin: 0; }</style>
    </head>
    <body>
        <div id="redoc"></div>
        <script src="https://cdn.jsdelivr.net/npm/redoc@2.5.3/bundles/redoc.standalone.js"></script>
        <script>
            Redoc.init(${JSON.stringify(redocDocument).replace(/</g, '\\u003c')}, { requiredPropsFirst: true }, document.getElementById('redoc'))
        </script>
    </body>
</html>
`,
    )
    console.log(`API documentation generated in ${directory}`)
}

generateApiDocs().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
