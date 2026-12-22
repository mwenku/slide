import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'

const files = new Map([
    ['/', ['index.html', 'text/html; charset=utf-8']],
    ['/index.html', ['index.html', 'text/html; charset=utf-8']],
    ['/openapi.json', ['openapi.json', 'application/json; charset=utf-8']],
])
const port = Number(process.env.API_DOCS_PORT ?? 4000)

const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' }).end()
        return
    }
    const file = files.get(new URL(request.url, 'http://localhost').pathname)
    if (!file) {
        response.writeHead(404).end('Not found')
        return
    }
    try {
        const body = await readFile(new URL(`../docs/generated/${file[0]}`, import.meta.url))
        response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' })
        response.end(request.method === 'HEAD' ? undefined : body)
    } catch (error) {
        console.error(error)
        response.writeHead(500).end('API documentation is unavailable. Run npm run docs:generate first.')
    }
})

server.on('error', (error) => {
    console.error(error)
    process.exitCode = 1
})
server.listen(port, '127.0.0.1', () => {
    console.log(`API documentation: http://127.0.0.1:${port}`)
})
