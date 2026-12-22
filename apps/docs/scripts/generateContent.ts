import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { assertPublicDocument, createApiReference, getDocumentationSettings, prepareGuide } from './documentation'

async function generateContent() {
    const repositoryDirectory = resolve(__dirname, '../../..')
    const generatedDirectory = resolve(__dirname, '../.generated')
    const settings = getDocumentationSettings(process.env)
    const generation = spawnSync('npm', ['run', 'docs:generate'], {
        cwd: repositoryDirectory,
        env: { ...process.env, API_DOCS_SERVER_URL: settings.apiUrl },
        stdio: 'inherit',
    })
    if (generation.error) throw generation.error
    if (generation.status !== 0) throw new Error('Public OpenAPI generation failed')

    const [specification, guide] = await Promise.all([
        readFile(resolve(repositoryDirectory, 'apps/partners/docs/generated/openapi.json'), 'utf8'),
        readFile(resolve(repositoryDirectory, 'docs/readme/getting-started.md'), 'utf8'),
    ])
    const document: unknown = JSON.parse(specification)
    assertPublicDocument(document)
    const apiReference = createApiReference(document)
    const gettingStarted = prepareGuide(guide, settings)

    await mkdir(resolve(generatedDirectory, 'docs'), { recursive: true })
    await mkdir(resolve(generatedDirectory, 'static'), { recursive: true })
    await writeFile(resolve(generatedDirectory, 'docs/getting-started.md'), gettingStarted)
    await writeFile(resolve(generatedDirectory, 'docs/api-reference.md'), apiReference)
    await writeFile(resolve(generatedDirectory, 'static/openapi.json'), `${JSON.stringify(document, null, 4)}\n`)
}

generateContent().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
