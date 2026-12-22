type JsonSchema = Record<string, unknown> | boolean
type Content = Record<string, { schema: JsonSchema }>
type Security = Record<string, string[]>[]
type Parameter = { name: string; in: string; required?: boolean; description?: string; schema: JsonSchema }
type Response = {
    description: string
    content?: Content
    headers?: Record<string, { description?: string; schema: JsonSchema }>
}
type Operation = {
    operationId: string
    summary: string
    description?: string
    tags?: string[]
    security?: Security
    parameters?: Parameter[]
    requestBody?: { required?: boolean; description?: string; content: Content }
    responses: Record<string, Response>
}
export type PublicApiDocument = {
    openapi: string
    info: { title: string; version: string; description?: string }
    servers: { url: string }[]
    tags?: { name: string; description?: string }[]
    security?: Security
    paths: Record<string, Record<string, Operation>>
    components: {
        securitySchemes: Record<string, { type: string; in: string; name: string; description?: string }>
        schemas: Record<string, JsonSchema>
    }
}
export type DocumentationSettings = {
    siteUrl: string
    apiUrl: string
    onboardingContact: string
    amountUnit: string
}

function documentationUrl(value: string, name: string) {
    let url: URL
    try {
        url = new URL(value)
    } catch {
        throw new Error(`Invalid documentation URL: ${name}`)
    }
    if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        /\s/.test(value)
    ) {
        throw new Error(`Invalid documentation URL: ${name}`)
    }
    return url
}

export function getDocumentationSettings(environment: Record<string, string | undefined> = {}): DocumentationSettings {
    const siteUrl = documentationUrl(environment.DOCS_SITE_URL ?? 'http://localhost:3000', 'DOCS_SITE_URL').origin
    const apiUrl = documentationUrl(environment.DOCS_API_URL ?? `${siteUrl}/v1`, 'DOCS_API_URL').href.replace(
        /\/+$/,
        '',
    )
    const onboardingContact = environment.DOCS_ONBOARDING_CONTACT ?? 'your Slide team'
    const amountUnit = environment.DOCS_AMOUNT_UNIT ?? 'units agreed during onboarding'
    if (!onboardingContact.trim() || !amountUnit.trim() || /[\r\n]/.test(onboardingContact + amountUnit)) {
        throw new Error('Documentation contact and amount unit must be nonempty single-line values')
    }
    return { siteUrl, apiUrl, onboardingContact, amountUnit }
}

function markdownText(value: string) {
    return value
        .replace(/\s+/g, ' ')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/[\\`*_[\]#!|]/g, '\\$&')
}

function jsonBlock(value: unknown) {
    const json = JSON.stringify(value, null, 2)
    const longestFence = Math.max(2, ...(json.match(/`+/g) ?? []).map((match) => match.length))
    const fence = '`'.repeat(longestFence + 1)
    return `${fence}json\n${json}\n${fence}`
}

export function prepareGuide(source: string, settings: DocumentationSettings) {
    if (!source.trim()) throw new Error('Getting started guide is empty')
    const replacements: Record<string, string> = {
        ONBOARDING_CONTACT: markdownText(settings.onboardingContact),
        API_BASE_URL: documentationUrl(settings.apiUrl, 'DOCS_API_URL').href.replace(/\/+$/, ''),
        AMOUNT_UNIT: markdownText(settings.amountUnit),
    }
    const guide = source.replace(
        /\[(ONBOARDING_CONTACT|API_BASE_URL|AMOUNT_UNIT)\]/g,
        (_, name: string) => replacements[name],
    )
    return `---\nid: getting-started\nslug: /\ntitle: Getting started\n---\n\n${guide.trimEnd()}\n\n[Browse the API reference](./api-reference.md).\n`
}

function invalidDocument(): never {
    throw new Error('Invalid public OpenAPI document')
}

function object(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return invalidDocument()
    return value as Record<string, unknown>
}

function validateSchema(value: unknown) {
    if (typeof value === 'boolean') return
    object(value)
}

function validateContent(value: unknown) {
    const content = object(value)
    if (!Object.keys(content).length) invalidDocument()
    for (const media of Object.values(content)) validateSchema(object(media).schema)
}

function validateSecurity(value: unknown, schemes: Record<string, unknown>) {
    if (value === undefined) return
    if (!Array.isArray(value)) return invalidDocument()
    for (const requirement of value) {
        for (const [name, scopes] of Object.entries(object(requirement))) {
            rejectAdministration(name)
            if (!Object.hasOwn(schemes, name) || !Array.isArray(scopes) || scopes.length) invalidDocument()
        }
    }
}

function rejectAdministration(value: string) {
    if (!/admin/i.test(value)) return
    throw new Error('Public OpenAPI document must not contain administration paths, tags, or authentication')
}

export function assertPublicDocument(value: unknown): asserts value is PublicApiDocument {
    const document = object(value)
    const info = object(document.info)
    const components = object(document.components)
    const schemes = object(components.securitySchemes)
    const schemas = object(components.schemas)
    if (
        typeof document.openapi !== 'string' ||
        !document.openapi.startsWith('3.') ||
        typeof info.title !== 'string' ||
        !info.title.trim() ||
        typeof info.version !== 'string' ||
        !Array.isArray(document.servers) ||
        !document.servers.length ||
        !Object.hasOwn(schemas, 'ApiError')
    )
        invalidDocument()
    for (const server of document.servers) {
        const url = object(server).url
        if (typeof url !== 'string') return invalidDocument()
        documentationUrl(url, 'OpenAPI server')
    }
    for (const [name, value] of Object.entries(schemes)) {
        rejectAdministration(name)
        const scheme = object(value)
        if (
            !['partnerApiKey', 'applicationApiKey'].includes(name) ||
            scheme.type !== 'apiKey' ||
            scheme.in !== 'header' ||
            scheme.name !== 'X-Api-Key'
        )
            invalidDocument()
    }
    for (const [name, schema] of Object.entries(schemas)) {
        rejectAdministration(name)
        validateSchema(schema)
    }
    validateSecurity(document.security, schemes)
    if (document.tags !== undefined && !Array.isArray(document.tags)) invalidDocument()
    for (const value of (document.tags ?? []) as unknown[]) {
        const name = object(value).name
        if (typeof name !== 'string') return invalidDocument()
        rejectAdministration(name)
    }
    const paths = object(document.paths)
    if (!Object.keys(paths).length) invalidDocument()
    for (const [path, value] of Object.entries(paths)) {
        if (!path.startsWith('/')) invalidDocument()
        rejectAdministration(decodeURIComponent(path))
        const methods = object(value)
        if (!Object.keys(methods).length) invalidDocument()
        for (const [method, value] of Object.entries(methods)) {
            if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'].includes(method))
                invalidDocument()
            const operation = object(value)
            if (typeof operation.operationId !== 'string' || typeof operation.summary !== 'string') invalidDocument()
            rejectAdministration(operation.operationId as string)
            if (operation.tags !== undefined && !Array.isArray(operation.tags)) invalidDocument()
            for (const tag of (operation.tags ?? []) as unknown[]) {
                if (typeof tag !== 'string') return invalidDocument()
                rejectAdministration(tag)
            }
            validateSecurity(operation.security, schemes)
            if (operation.parameters !== undefined && !Array.isArray(operation.parameters)) invalidDocument()
            for (const value of (operation.parameters ?? []) as unknown[]) {
                const parameter = object(value)
                if (
                    typeof parameter.name !== 'string' ||
                    !['path', 'query', 'header', 'cookie'].includes(String(parameter.in))
                )
                    invalidDocument()
                validateSchema(parameter.schema)
            }
            if (operation.requestBody !== undefined) validateContent(object(operation.requestBody).content)
            const responses = object(operation.responses)
            if (!Object.keys(responses).length) invalidDocument()
            for (const value of Object.values(responses)) {
                const response = object(value)
                if (typeof response.description !== 'string') invalidDocument()
                if (response.content !== undefined) validateContent(response.content)
                if (response.headers !== undefined) {
                    for (const header of Object.values(object(response.headers))) validateSchema(object(header).schema)
                }
            }
        }
    }
}

function contentSections(content: Content | undefined, heading: string) {
    if (!content) return []
    return Object.entries(content).flatMap(([mediaType, media]) => [
        `${heading} ${markdownText(mediaType)}`,
        jsonBlock(media.schema),
    ])
}

export function createApiReference(value: unknown) {
    assertPublicDocument(value)
    const document = value
    const sections = [
        '---\nid: api-reference\nslug: /api-reference\ntitle: API reference\n---',
        '# API reference',
        `${markdownText(document.info.title)} · Version ${markdownText(document.info.version)}`,
        ...(document.info.description ? [markdownText(document.info.description)] : []),
        '[Getting started](./getting-started.md) · [Download OpenAPI JSON](pathname:///v1/docs/openapi.json)',
        '## Base URL',
        ...document.servers.map((server) => `- ${markdownText(server.url)}`),
        '## Authentication',
    ]
    for (const [name, scheme] of Object.entries(document.components.securitySchemes)) {
        sections.push(`### ${markdownText(name)}`, `Header: ${markdownText(scheme.name)}.`)
        if (scheme.description) sections.push(markdownText(scheme.description))
    }
    for (const [path, methods] of Object.entries(document.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
            const security = operation.security ?? document.security ?? []
            const authentication = security.length
                ? security
                      .map(
                          (requirement) =>
                              Object.keys(requirement)
                                  .map((name) => `[${markdownText(name)}](#authentication)`)
                                  .join(' + ') || 'none declared',
                      )
                      .join(' or ')
                : 'none declared in the OpenAPI contract'
            sections.push(`## ${method.toUpperCase()} ${markdownText(path)}`, markdownText(operation.summary))
            if (operation.description) sections.push(markdownText(operation.description))
            sections.push(`Operation ID: ${markdownText(operation.operationId)}.`, `Authentication: ${authentication}.`)
            if (operation.tags?.length) sections.push(`Tags: ${operation.tags.map(markdownText).join(', ')}.`)
            sections.push('### Parameters')
            if (!operation.parameters?.length) sections.push('No parameters declared.')
            for (const parameter of operation.parameters ?? []) {
                sections.push(
                    `#### ${markdownText(parameter.in)}: ${markdownText(parameter.name)} (${parameter.required ? 'required' : 'optional'})`,
                )
                if (parameter.description) sections.push(markdownText(parameter.description))
                sections.push(jsonBlock(parameter.schema))
            }
            sections.push('### Request body')
            if (!operation.requestBody) sections.push('No request body declared.')
            else {
                sections.push(operation.requestBody.required ? 'Required.' : 'Optional.')
                if (operation.requestBody.description) sections.push(markdownText(operation.requestBody.description))
                sections.push(...contentSections(operation.requestBody.content, '####'))
            }
            sections.push('### Responses')
            for (const [status, response] of Object.entries(operation.responses)) {
                sections.push(`#### HTTP ${markdownText(status)} — ${markdownText(response.description)}`)
                for (const [name, header] of Object.entries(response.headers ?? {})) {
                    sections.push(`##### Header: ${markdownText(name)}`)
                    if (header.description) sections.push(markdownText(header.description))
                    sections.push(jsonBlock(header.schema))
                }
                sections.push(...contentSections(response.content, '#####'))
            }
        }
    }
    sections.push('## Shared schemas', 'Response schema references resolve to the definitions below.')
    for (const [name, schema] of Object.entries(document.components.schemas)) {
        sections.push(`### ${markdownText(name)}`, jsonBlock(schema))
    }
    return `${sections.join('\n\n')}\n`
}
