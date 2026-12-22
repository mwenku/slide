import {
    assertPublicDocument,
    createApiReference,
    getDocumentationSettings,
    prepareGuide,
} from '../../scripts/documentation'
import { givenApiReference, givenGuide, givenPrivateDocument, givenPublicDocument } from './givenDocumentation'

describe('documentation settings', () => {
    it('uses the requested draft defaults', () => {
        expect(getDocumentationSettings()).toStrictEqual({
            siteUrl: 'http://localhost:3000',
            apiUrl: 'http://localhost:3000/v1',
            onboardingContact: 'your Slide team',
            amountUnit: 'units agreed during onboarding',
        })
    })

    it('derives the API URL from the configured site origin', () => {
        expect(getDocumentationSettings({ DOCS_SITE_URL: 'https://docs.example.com/hosting' })).toStrictEqual({
            siteUrl: 'https://docs.example.com',
            apiUrl: 'https://docs.example.com/v1',
            onboardingContact: 'your Slide team',
            amountUnit: 'units agreed during onboarding',
        })
    })

    it('uses explicit onboarding settings and removes the API trailing slash', () => {
        expect(
            getDocumentationSettings({
                DOCS_SITE_URL: 'https://docs.example.com',
                DOCS_API_URL: 'https://api.example.com/v1/',
                DOCS_ONBOARDING_CONTACT: 'support@example.com',
                DOCS_AMOUNT_UNIT: 'confirmed example units',
            }),
        ).toStrictEqual({
            siteUrl: 'https://docs.example.com',
            apiUrl: 'https://api.example.com/v1',
            onboardingContact: 'support@example.com',
            amountUnit: 'confirmed example units',
        })
    })

    it.each(['DOCS_SITE_URL', 'DOCS_API_URL'])('rejects unsafe URLs in %s', (name) => {
        for (const url of [
            '',
            'not-a-url',
            'ftp://api.example.com',
            'https://user:secret@api.example.com',
            'https://api.example.com?key=value',
            'https://api.example.com#fragment',
            ' https://api.example.com',
        ]) {
            expect(() => getDocumentationSettings({ [name]: url })).toThrow(
                new Error(`Invalid documentation URL: ${name}`),
            )
        }
    })

    it.each(['DOCS_ONBOARDING_CONTACT', 'DOCS_AMOUNT_UNIT'])('rejects missing or multiline text in %s', (name) => {
        for (const value of ['', '  ', 'first\nsecond']) {
            expect(() => getDocumentationSettings({ [name]: value })).toThrow(
                new Error('Documentation contact and amount unit must be nonempty single-line values'),
            )
        }
    })
})

describe('prepareGuide', () => {
    it('preserves draft content and replaces every known placeholder only in generated output', () => {
        expect(prepareGuide(givenGuide(), getDocumentationSettings())).toBe(
            '---\nid: getting-started\nslug: /\ntitle: Getting started\n---\n\n# Getting started\n\nContact your Slide team.\n\n```dotenv\nSLIDE_BASE_URL="http://localhost:3000/v1"\n```\n\nAmounts use units agreed during onboarding. Contact your Slide team.\n\n[Browse the API reference](./api-reference.md).\n',
        )
    })

    it('escapes configured text and preserves literal braces in plain Markdown', () => {
        const settings = getDocumentationSettings({
            DOCS_ONBOARDING_CONTACT: '<team> & [support]',
            DOCS_AMOUNT_UNIT: 'agreed *units*',
        })

        expect(prepareGuide('# Guide\n\n[ONBOARDING_CONTACT]: [AMOUNT_UNIT]. `{paymentId}`\n', settings)).toBe(
            '---\nid: getting-started\nslug: /\ntitle: Getting started\n---\n\n# Guide\n\n&lt;team&gt; &amp; \\[support\\]: agreed \\*units\\*. `{paymentId}`\n\n[Browse the API reference](./api-reference.md).\n',
        )
    })

    it.each(['', ' \n'])('rejects an empty guide %j', (guide) => {
        expect(() => prepareGuide(guide, getDocumentationSettings())).toThrow(
            new Error('Getting started guide is empty'),
        )
    })

    it('rejects an unsafe API URL passed directly to guide preparation', () => {
        expect(() =>
            prepareGuide(givenGuide(), { ...getDocumentationSettings(), apiUrl: 'javascript:alert(1)' }),
        ).toThrow(new Error('Invalid documentation URL: DOCS_API_URL'))
    })
})

describe('public API reference', () => {
    it('renders complete parameter, authentication, request, response, header, and shared error contracts', () => {
        const document = givenPublicDocument()
        const originalDocument = structuredClone(document)

        expect(createApiReference(document)).toBe(givenApiReference())
        expect(document).toStrictEqual(originalDocument)
    })

    it('allows an ordinary public hostname and description containing admin', () => {
        const document = givenPublicDocument()
        document.servers = [{ url: 'https://admin.example.com/v1' }]
        document.info.description = 'Contact admin@example.com.'

        expect(createApiReference(document)).toBe(
            givenApiReference()
                .replace('https://api.example.com/v1', 'https://admin.example.com/v1')
                .replace('Public application contracts.', 'Contact admin@example.com.'),
        )
    })

    it('inherits global authentication and identifies explicitly unauthenticated operations', () => {
        const document = givenPublicDocument()
        const operation = document.paths['/apps/{appId}'].patch
        document.security = [{ partnerApiKey: [] }]
        delete operation.security
        expect(createApiReference(document)).toBe(givenApiReference())

        operation.security = []
        expect(createApiReference(document)).toBe(
            givenApiReference().replace(
                'Authentication: [partnerApiKey](#authentication).',
                'Authentication: none declared in the OpenAPI contract.',
            ),
        )
    })

    it('keeps schema fence text and markup inside a JSON code block', () => {
        const document = givenPublicDocument()
        document.paths['/apps/{appId}'].patch.requestBody!.content['application/json'].schema = {
            description: '``` <script>{value}</script>',
        }

        expect(createApiReference(document)).toBe(
            givenApiReference().replace(
                '```json\n{}\n```',
                '````json\n{\n  "description": "``` <script>{value}</script>"\n}\n````',
            ),
        )
    })

    it.each([
        'path',
        'encoded path',
        'top-level tag',
        'operation tag',
        'operation identifier',
        'security scheme',
        'global security',
        'operation security',
        'schema identifier',
    ])('rejects administration in %s', (location) => {
        expect(() => createApiReference(givenPrivateDocument(location))).toThrow(
            new Error('Public OpenAPI document must not contain administration paths, tags, or authentication'),
        )
    })

    it.each([null, [], {}, { openapi: '3.1.0' }].map((document) => ({ document })))(
        'rejects missing document contracts $document',
        ({ document }) => {
            expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))
        },
    )

    it('rejects an empty operation list', () => {
        expect(() => createApiReference({ ...givenPublicDocument(), paths: {} })).toThrow(
            new Error('Invalid public OpenAPI document'),
        )
    })

    it('rejects a missing shared error schema', () => {
        const document = givenPublicDocument()
        document.components.schemas = {}

        expect(() => createApiReference(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects undeclared authentication and bearer credentials under a public scheme name', () => {
        const document = givenPublicDocument()
        document.paths['/apps/{appId}'].patch.security = [{ systemBearer: [] }]
        expect(() => createApiReference(document)).toThrow(new Error('Invalid public OpenAPI document'))

        document.paths['/apps/{appId}'].patch.security = [{ partnerApiKey: [] }]
        document.components.securitySchemes.partnerApiKey.type = 'http'
        expect(() => createApiReference(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects missing response contracts and malformed request content', () => {
        const document = givenPublicDocument()
        const operation = document.paths['/apps/{appId}'].patch
        operation.responses = {}
        expect(() => createApiReference(document)).toThrow(new Error('Invalid public OpenAPI document'))

        operation.responses = givenPublicDocument().paths['/apps/{appId}'].patch.responses
        operation.requestBody!.content = {}
        expect(() => createApiReference(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects credentials in a public server URL', () => {
        const document = givenPublicDocument()
        document.servers = [{ url: 'https://secret@api.example.com/v1' }]

        expect(() => createApiReference(document)).toThrow(new Error('Invalid documentation URL: OpenAPI server'))
    })
})
