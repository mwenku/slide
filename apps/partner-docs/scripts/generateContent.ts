import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { assertPublicDocument, getDocumentationSettings, prepareGuide } from './documentation'
import { guidePages } from './guidePages'

async function generateContent() {
    const documentationDirectory = resolve(__dirname, '..')
    const generatedDirectory = resolve(__dirname, '../.generated')
    const settings = getDocumentationSettings(process.env)
    const generation = spawnSync('npm', ['run', 'generate:openapi'], {
        cwd: documentationDirectory,
        env: { ...process.env, API_DOCS_SERVER_URL: settings.apiUrl },
        stdio: 'inherit',
    })
    if (generation.error) throw generation.error
    if (generation.status !== 0) throw new Error('Public OpenAPI generation failed')

    const specification = await readFile(resolve(generatedDirectory, 'openapi/openapi.json'), 'utf8')
    const document: unknown = JSON.parse(specification)
    assertPublicDocument(document)
    const guides = await Promise.all(
        guidePages.map(async (page) => ({
            id: page.id,
            content: prepareGuide(
                await readFile(resolve(documentationDirectory, 'content', page.source), 'utf8'),
                settings,
                page,
            ),
        })),
    )

    await rm(resolve(generatedDirectory, 'docs'), { recursive: true, force: true })
    await rm(resolve(generatedDirectory, 'static'), { recursive: true, force: true })
    await mkdir(resolve(generatedDirectory, 'docs'), { recursive: true })
    await mkdir(resolve(generatedDirectory, 'static'), { recursive: true })
    for (const guide of guides) {
        await writeFile(resolve(generatedDirectory, `docs/${guide.id}.md`), guide.content)
    }
    await writeFile(resolve(generatedDirectory, 'static/openapi.json'), `${JSON.stringify(document, null, 4)}\n`)
    await writeFile(resolve(generatedDirectory, 'sidebar.json'), '[]\n')

    const reference = spawnSync('npm', ['run', 'generate:reference'], {
        cwd: resolve(__dirname, '..'),
        env: process.env,
        stdio: 'inherit',
    })
    if (reference.error) throw reference.error
    if (reference.status !== 0) throw new Error('API reference generation failed')
    const sidebar = await import(resolve(generatedDirectory, 'docs/reference/sidebar.ts'))
    await writeFile(resolve(generatedDirectory, 'sidebar.json'), `${JSON.stringify(sidebar.default, null, 4)}\n`)
}

generateContent().catch((error: unknown) => {
    console.error(error)
    process.exitCode = 1
})
