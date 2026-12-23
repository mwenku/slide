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
    markdown: { format: 'detect' },
    presets: [
        [
            'classic',
            {
                docs: {
                    path: '.generated/docs',
                    routeBasePath: '/',
                    sidebarPath: fileURLToPath(new URL('./sidebars.mjs', import.meta.url)),
                    docItemComponent: '@theme/ApiItem',
                },
                blog: false,
                pages: false,
                theme: { customCss: fileURLToPath(new URL('./src/css/custom.css', import.meta.url)) },
            },
        ],
    ],
    plugins: [
        [
            'docusaurus-plugin-openapi-docs',
            {
                id: 'openapi',
                docsPluginId: 'classic',
                config: {
                    partners: {
                        specPath: '.generated/static/openapi.json',
                        outputDir: '.generated/docs/reference',
                        downloadUrl: '/v1/docs/openapi.json',
                        showInfoPage: false,
                        externalJsonProps: false,
                        template: 'templates/operation.mustache',
                        sidebarOptions: { groupPathsBy: 'tag', sidebarCollapsed: false },
                    },
                },
            },
        ],
    ],
    themes: ['docusaurus-theme-openapi-docs'],
    themeConfig: {
        colorMode: { defaultMode: 'light', respectPrefersColorScheme: true },
        docs: { sidebar: { hideable: true, autoCollapseCategories: true } },
        api: {
            authPersistence: false,
            sidebarMethodBadges: true,
            schemaExpansion: { enabled: true, default: 1, max: 4, persist: false },
        },
        prism: { additionalLanguages: ['bash', 'json', 'http'] },
        languageTabs: [{ language: 'curl' }, { language: 'nodejs' }, { language: 'python' }],
        navbar: {
            title: 'Slide',
            items: [
                { type: 'docSidebar', sidebarId: 'guides', label: 'Guides', position: 'left' },
                { type: 'docSidebar', sidebarId: 'apiReference', label: 'API reference', position: 'left' },
                { href: 'pathname:///v1/docs/openapi.json', label: 'OpenAPI JSON', position: 'right' },
            ],
        },
    },
}
