import { fileURLToPath } from 'node:url'

const configuredUrl = process.env.DOCS_SITE_URL ?? 'http://localhost:3000'
const siteUrl = new URL(configuredUrl)
if (
    !['http:', 'https:'].includes(siteUrl.protocol) ||
    siteUrl.username ||
    siteUrl.password ||
    siteUrl.search ||
    siteUrl.hash ||
    /\s/.test(configuredUrl)
) {
    throw new Error('Invalid documentation URL: DOCS_SITE_URL')
}

export default {
    title: 'Slide Partners API',
    url: siteUrl.origin,
    baseUrl: '/v1/docs/',
    trailingSlash: true,
    onBrokenLinks: 'throw',
    staticDirectories: ['.generated/static'],
    markdown: { format: 'md' },
    presets: [
        [
            'classic',
            {
                docs: {
                    path: '.generated/docs',
                    routeBasePath: '/',
                    sidebarPath: fileURLToPath(new URL('./sidebars.mjs', import.meta.url)),
                },
                blog: false,
                pages: false,
            },
        ],
    ],
    themeConfig: {
        navbar: {
            title: 'Slide',
            items: [
                { type: 'doc', docId: 'getting-started', label: 'Getting started', position: 'left' },
                { type: 'doc', docId: 'api-reference', label: 'API reference', position: 'left' },
                { href: 'pathname:///v1/docs/openapi.json', label: 'OpenAPI JSON', position: 'right' },
            ],
        },
    },
}
