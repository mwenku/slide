import { assertPublicDocument, getDocumentationSettings, prepareGuide } from '../../scripts/documentation'
import { givenGuide, givenPrivateDocument, givenPublicDocument } from './givenDocumentation'

describe('documentation settings', () => {
    it('uses the sandbox API by default', () => {
        expect(getDocumentationSettings()).toStrictEqual({
            siteUrl: 'http://localhost:3000',
            apiUrl: 'https://slideapi-partners-staging.up.railway.app/v1',
            onboardingContact: 'your Slide team',
        })
    })

    it('keeps the sandbox API when the documentation site origin changes', () => {
        expect(getDocumentationSettings({ DOCS_SITE_URL: 'https://docs.example.com/hosting' })).toStrictEqual({
            siteUrl: 'https://docs.example.com',
            apiUrl: 'https://slideapi-partners-staging.up.railway.app/v1',
            onboardingContact: 'your Slide team',
        })
    })

    it('does not publish a production service URL from the application environment', () => {
        expect(getDocumentationSettings({ PARTNER_SERVICE_LIVE_URL: 'https://production.example.com' })).toStrictEqual({
            siteUrl: 'http://localhost:3000',
            apiUrl: 'https://slideapi-partners-staging.up.railway.app/v1',
            onboardingContact: 'your Slide team',
        })
    })

    it('uses explicit onboarding settings and removes the API trailing slash', () => {
        expect(
            getDocumentationSettings({
                DOCS_SITE_URL: 'https://docs.example.com',
                DOCS_API_URL: 'https://api.example.com/v1/',
                DOCS_ONBOARDING_CONTACT: 'support@example.com',
            }),
        ).toStrictEqual({
            siteUrl: 'https://docs.example.com',
            apiUrl: 'https://api.example.com/v1',
            onboardingContact: 'support@example.com',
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

    it('rejects a missing or multiline onboarding contact', () => {
        for (const value of ['', '  ', 'first\nsecond', 'first\rsecond']) {
            expect(() => getDocumentationSettings({ DOCS_ONBOARDING_CONTACT: value })).toThrow(
                new Error('Onboarding contact must be a nonempty single-line value'),
            )
        }
    })
})

describe('prepareGuide', () => {
    it('preserves guide content and replaces every known placeholder', () => {
        expect(prepareGuide(givenGuide(), getDocumentationSettings())).toBe(
            '---\nid: getting-started\nslug: /\ntitle: "Getting started"\n---\n\n# Getting started\n\nContact your Slide team.\n\n```dotenv\nSLIDE_BASE_URL="https://slideapi-partners-staging.up.railway.app/v1"\n```\n\nAmounts use numeric kwacha. Contact your Slide team.\n',
        )
    })

    it('escapes configured text and preserves unknown placeholders and literal braces', () => {
        const settings = getDocumentationSettings({
            DOCS_ONBOARDING_CONTACT: '<team> & [support]',
        })

        expect(prepareGuide('# Guide\n\n[ONBOARDING_CONTACT]. [UNKNOWN] `{paymentId}`\n', settings)).toBe(
            '---\nid: getting-started\nslug: /\ntitle: "Getting started"\n---\n\n# Guide\n\n&lt;team&gt; &amp; \\[support\\]. [UNKNOWN] `{paymentId}`\n',
        )
    })

    it('uses page-specific metadata', () => {
        expect(
            prepareGuide('# Payments\n\nUse [API_BASE_URL].\n', getDocumentationSettings(), {
                id: 'payments',
                slug: '/payments',
                title: 'Payments',
            }),
        ).toBe(
            '---\nid: payments\nslug: /payments\ntitle: "Payments"\n---\n\n# Payments\n\nUse https://slideapi-partners-staging.up.railway.app/v1.\n',
        )
    })

    it.each(['', ' \n'])('rejects an empty guide %j', (guide) => {
        expect(() => prepareGuide(guide, getDocumentationSettings())).toThrow(new Error('Documentation guide is empty'))
    })

    it('rejects an unsafe API URL passed directly to guide preparation', () => {
        expect(() =>
            prepareGuide(givenGuide(), { ...getDocumentationSettings(), apiUrl: 'javascript:alert(1)' }),
        ).toThrow(new Error('Invalid documentation URL: DOCS_API_URL'))
    })
})

describe('assertPublicDocument', () => {
    it('accepts complete public contracts without changing the document', () => {
        const document = givenPublicDocument()
        const originalDocument = structuredClone(document)

        expect(() => assertPublicDocument(document)).not.toThrow()
        expect(document).toStrictEqual(originalDocument)
    })

    it('allows an ordinary public hostname and description mentioning a provider administrator', () => {
        const document = givenPublicDocument()
        document.servers = [{ url: 'https://admin.provider.example.com/v1' }]
        document.info.description = 'Contact the provider administrator at admin@example.com.'

        expect(() => assertPublicDocument(document)).not.toThrow()
    })

    it('accepts global authentication and explicitly unauthenticated operations', () => {
        const document = givenPublicDocument()
        const operation = document.paths['/apps/{appId}'].patch
        document.security = [{ partnerApiKey: [] }]
        delete operation.security
        expect(() => assertPublicDocument(document)).not.toThrow()

        operation.security = []
        expect(() => assertPublicDocument(document)).not.toThrow()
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
        expect(() => assertPublicDocument(givenPrivateDocument(location))).toThrow(
            new Error('Partner OpenAPI document must not contain administration or provider callback operations'),
        )
    })

    it.each([
        'provider path',
        'encoded provider path',
        'provider root path',
        'provider identifier path',
        'provider top-level tag',
        'provider operation tag',
        'provider operation identifier',
        'provider security scheme',
        'provider global security',
        'provider operation security',
        'provider schema identifier',
    ])('rejects provider callbacks in %s', (location) => {
        expect(() => assertPublicDocument(givenPrivateDocument(location))).toThrow(
            new Error('Partner OpenAPI document must not contain administration or provider callback operations'),
        )
    })

    it.each([null, [], {}, { openapi: '3.1.0' }].map((document) => ({ document })))(
        'rejects missing document contracts $document',
        ({ document }) => {
            expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))
        },
    )

    it('rejects an empty operation list', () => {
        expect(() => assertPublicDocument({ ...givenPublicDocument(), paths: {} })).toThrow(
            new Error('Invalid public OpenAPI document'),
        )
    })

    it('rejects a missing shared error schema', () => {
        const document = givenPublicDocument()
        document.components.schemas = {}

        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects undeclared authentication and bearer credentials under a public scheme name', () => {
        const document = givenPublicDocument()
        document.paths['/apps/{appId}'].patch.security = [{ systemBearer: [] }]
        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))

        document.paths['/apps/{appId}'].patch.security = [{ partnerApiKey: [] }]
        document.components.securitySchemes.partnerApiKey.type = 'http'
        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects missing response contracts and malformed request content', () => {
        const document = givenPublicDocument()
        const operation = document.paths['/apps/{appId}'].patch
        operation.responses = {}
        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))

        operation.responses = givenPublicDocument().paths['/apps/{appId}'].patch.responses
        operation.requestBody!.content = {}
        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid public OpenAPI document'))
    })

    it('rejects credentials in a public server URL', () => {
        const document = givenPublicDocument()
        document.servers = [{ url: 'https://secret@api.example.com/v1' }]

        expect(() => assertPublicDocument(document)).toThrow(new Error('Invalid documentation URL: OpenAPI server'))
    })
})
