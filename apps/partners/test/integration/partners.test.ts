import { digestApiKey } from '@slide/core'
import { randomUUID } from 'node:crypto'
import { decryptWebhookSecret } from '../../src/clients/webhookSecrets'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartner, givenPartnerApp, givenPartnerApplication } from './givenPartnerApp'

const identifierPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const apiKeyPattern = /^slide_sk_[a-f0-9]{64}$/
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
type AuthenticationCase = { name: string; headers: Record<string, string> }

function givenApiKeyHeaders(apiKey: string) {
    return { 'x-api-key': apiKey }
}

function givenCursor(record: { id: string; createdAt: string }) {
    return Buffer.from(JSON.stringify({ id: record.id, createdAt: record.createdAt })).toString('base64url')
}

function expectResponse(response: Awaited<ReturnType<PartnerApp['request']>>, status: number, body: unknown) {
    expect({ status: response.status, body: response.body }).toStrictEqual({ status, body })
}

function givenStoredApiKey(partnerId: string, applicationId: string | null, apiKey: string, active = true) {
    return {
        id: expect.stringMatching(identifierPattern),
        partnerId,
        applicationId,
        digest: digestApiKey(apiKey),
        active,
        createdAt: expect.any(Date),
    }
}

function givenApplicationConfiguration(
    application: Awaited<ReturnType<typeof givenPartnerApplication>>['application'],
    changes: Record<string, unknown> = {},
) {
    return {
        ...application,
        collectionWebhookUrl: null,
        payoutWebhookUrl: null,
        webhookSecretConfigured: false,
        collateral: 0,
        reservedCollateral: 0,
        collectionFee: 0,
        payoutFee: 0,
        currency: 'ZMW',
        ...changes,
    }
}

function givenStoredApplication(
    application: Awaited<ReturnType<typeof givenPartnerApplication>>['application'],
    changes: Record<string, unknown> = {},
) {
    return {
        ...application,
        createdAt: new Date(application.createdAt),
        collateral: 0n,
        reservedCollateral: 0n,
        collectionFee: 0n,
        payoutFee: 0n,
        collectionWebhookUrl: null,
        payoutWebhookUrl: null,
        webhookSecretEncrypted: null,
        ...changes,
    }
}

async function givenPartnerWithApplication(fixture: PartnerApp) {
    const { partner, apiKey: partnerApiKey } = await givenPartner(fixture)
    const { application, apiKey: applicationApiKey } = await givenPartnerApplication(fixture, partnerApiKey)
    return {
        partner,
        application,
        partnerApiKey,
        applicationApiKey,
        partnerHeaders: givenApiKeyHeaders(partnerApiKey),
        applicationHeaders: givenApiKeyHeaders(applicationApiKey),
    }
}

async function givenStoredRecords(fixture: PartnerApp) {
    return {
        partners: await fixture.database.partner.findMany({ orderBy: { id: 'asc' } }),
        applications: await fixture.database.application.findMany({ orderBy: { id: 'asc' } }),
        apiKeys: await fixture.database.apiKey.findMany({ orderBy: { id: 'asc' } }),
    }
}

async function givenWebhookApplication(fixture: PartnerApp) {
    const partnerApplication = await givenPartnerWithApplication(fixture)
    const webhookSecret = 's'.repeat(32)
    const configuration = givenApplicationConfiguration(partnerApplication.application, {
        collectionWebhookUrl: 'https://example.test/collections',
        payoutWebhookUrl: 'https://example.test/payouts',
        webhookSecretConfigured: true,
    })
    const response = await fixture.request(
        'PATCH',
        '/partner/config',
        {
            collectionWebhookUrl: configuration.collectionWebhookUrl,
            payoutWebhookUrl: configuration.payoutWebhookUrl,
            webhookSecret,
        },
        partnerApplication.applicationHeaders,
    )
    expectResponse(response, 200, { message: 'Ok', data: { config: configuration } })
    return { ...partnerApplication, configuration, webhookSecret }
}

describe('partners HTTP integration', () => {
    let fixture: PartnerApp

    beforeAll(async () => {
        fixture = await givenPartnerApp()
    })

    beforeEach(async () => {
        await fixture.reset()
    })

    afterAll(async () => {
        await fixture?.close()
    })

    it('creates, reads and lists the complete partner contract while storing only the key digest', async () => {
        const response = await fixture.request(
            'POST',
            '/admin/partners',
            {
                name: ' Slide Partner ',
                email: 'partner@example.test',
            },
            fixture.adminHeaders,
        )

        expectResponse(response, 200, {
            message: 'Ok',
            data: {
                partner: {
                    id: expect.stringMatching(identifierPattern),
                    name: 'Slide Partner',
                    email: 'partner@example.test',
                    active: true,
                    createdAt: expect.stringMatching(timestampPattern),
                },
                apiKey: expect.stringMatching(apiKeyPattern),
            },
        })
        expect(response.headers.get('cache-control')).toBe('no-store')
        const { partner, apiKey } = response.body.data
        expect(await fixture.database.partner.findUnique({ where: { id: partner.id } })).toStrictEqual({
            ...partner,
            createdAt: new Date(partner.createdAt),
        })
        expect(await fixture.database.apiKey.findMany()).toStrictEqual([givenStoredApiKey(partner.id, null, apiKey)])
        expectResponse(
            await fixture.request('GET', `/admin/partners/${partner.id}`, undefined, fixture.adminHeaders),
            200,
            {
                message: 'Ok',
                data: { partner },
            },
        )
        expectResponse(await fixture.request('GET', '/admin/partners', undefined, fixture.adminHeaders), 200, {
            message: 'Ok',
            data: { partners: [partner] },
        })
    })

    it('patches partner details and persists the complete updated record without changing its key', async () => {
        const { partner } = await givenPartner(fixture)
        const apiKeys = await fixture.database.apiKey.findMany()
        const changes = { name: ' Renamed Partner ', email: 'renamed@example.test', active: false }
        const updatedPartner = { ...partner, ...changes, name: 'Renamed Partner' }

        expectResponse(
            await fixture.request('PATCH', `/admin/partners/${partner.id}`, changes, fixture.adminHeaders),
            200,
            {
                message: 'Ok',
                data: { partner: updatedPartner },
            },
        )
        expectResponse(
            await fixture.request('GET', `/admin/partners/${partner.id}`, undefined, fixture.adminHeaders),
            200,
            {
                message: 'Ok',
                data: { partner: updatedPartner },
            },
        )
        expect(await fixture.database.partner.findUnique({ where: { id: partner.id } })).toStrictEqual({
            ...updatedPartner,
            createdAt: new Date(partner.createdAt),
        })
        expect(await fixture.database.apiKey.findMany()).toStrictEqual(apiKeys)
    })

    it('paginates partners and owned applications by timestamp and identifier without writes', async () => {
        const first = await givenPartnerWithApplication(fixture)
        const second = await givenPartnerWithApplication(fixture)
        const { partner: olderPartner } = await givenPartner(fixture, { name: 'Older Partner' })
        const { application: secondApplication } = await givenPartnerApplication(fixture, first.partnerApiKey, 'Second')
        const { application: olderApplication } = await givenPartnerApplication(fixture, first.partnerApiKey, 'Older')
        const createdAt = '2026-12-20T00:00:00.000Z'
        const olderCreatedAt = '2026-12-19T00:00:00.000Z'
        await fixture.database.partner.updateMany({ data: { createdAt: new Date(createdAt) } })
        await fixture.database.application.updateMany({ data: { createdAt: new Date(createdAt) } })
        await fixture.database.partner.update({
            where: { id: olderPartner.id },
            data: { createdAt: new Date(olderCreatedAt) },
        })
        await fixture.database.application.update({
            where: { id: olderApplication.id },
            data: { createdAt: new Date(olderCreatedAt) },
        })
        const partners = [first.partner, second.partner]
            .map((partner) => ({ ...partner, createdAt }))
            .sort((firstPartner, secondPartner) => secondPartner.id.localeCompare(firstPartner.id))
        const applications = [first.application, secondApplication]
            .map((application) => ({ ...application, createdAt }))
            .sort((firstApplication, nextApplication) => nextApplication.id.localeCompare(firstApplication.id))
        const records = await givenStoredRecords(fixture)

        for (const { path, headers, field, items } of [
            {
                path: '/admin/partners',
                headers: fixture.adminHeaders,
                field: 'partners',
                items: [...partners, { ...olderPartner, createdAt: olderCreatedAt }],
            },
            {
                path: '/apps',
                headers: first.partnerHeaders,
                field: 'apps',
                items: [...applications, { ...olderApplication, createdAt: olderCreatedAt }],
            },
        ]) {
            let query = '?limit=1'
            for (const [index, item] of items.entries()) {
                const cursor = givenCursor(item)
                expectResponse(await fixture.request('GET', `${path}${query}`, undefined, headers), 200, {
                    message: 'Ok',
                    data: { [field]: [item], ...(index < items.length - 1 && { cursor }) },
                })
                query = `?limit=1&cursor=${cursor}`
            }
            expectResponse(await fixture.request('GET', `${path}${query}`, undefined, headers), 200, {
                message: 'Ok',
                data: { [field]: [] },
            })
        }
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
    })

    it.each([
        { query: 'limit=0', errors: { limit: ['Invalid string: must match pattern /^[1-9]\\d*$/'] } },
        { query: 'limit=101', errors: { limit: ['Too big: expected number to be <=100'] } },
        { query: 'cursor=invalid', errors: { cursor: ['Invalid cursor'] } },
        { query: 'partnerId=invalid', errors: { _root: ['Unrecognized key: "partnerId"'] } },
    ])('rejects invalid partner and application list query $query without writes', async ({ query, errors }) => {
        const { partnerHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        for (const { path, headers } of [
            { path: '/admin/partners', headers: fixture.adminHeaders },
            { path: '/apps', headers: partnerHeaders },
        ]) {
            expectResponse(await fixture.request('GET', `${path}?${query}`, undefined, headers), 400, {
                message: 'Validation error',
                validationErrors: errors,
            })
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it.each<AuthenticationCase>([
        { name: 'missing', headers: {} },
        { name: 'invalid', headers: { Authorization: `Bearer ${'x'.repeat(64)}` } },
    ])('rejects $name admin authorization on every admin handler without writes', async ({ headers }) => {
        const { partner } = await givenPartner(fixture)
        const records = await givenStoredRecords(fixture)

        for (const { method, path, body } of [
            {
                method: 'POST',
                path: '/admin/partners',
                body: { name: 'Rejected Partner', email: 'rejected@example.test' },
            },
            { method: 'GET', path: '/admin/partners', body: undefined },
            { method: 'GET', path: `/admin/partners/${partner.id}`, body: undefined },
            { method: 'PATCH', path: `/admin/partners/${partner.id}`, body: { active: false } },
            { method: 'POST', path: `/admin/partners/${partner.id}/key/generate`, body: undefined },
        ]) {
            expectResponse(await fixture.request(method, path, body, headers), 401, { message: 'Unauthorised' })
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it('rejects invalid partner creation and empty patches without changing persisted records', async () => {
        const { partner } = await givenPartner(fixture)
        const records = await givenStoredRecords(fixture)

        expectResponse(
            await fixture.request(
                'POST',
                '/admin/partners',
                {
                    name: ' ',
                    email: 'invalid',
                },
                fixture.adminHeaders,
            ),
            400,
            {
                message: 'Validation error',
                validationErrors: {
                    name: ['Too small: expected string to have >=1 characters'],
                    email: ['Invalid email address'],
                },
            },
        )
        expectResponse(await fixture.request('PATCH', `/admin/partners/${partner.id}`, {}, fixture.adminHeaders), 400, {
            message: 'Validation error',
            validationErrors: { _root: ['At least one field is required'] },
        })
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
    })

    it.each([
        { name: 'unknown UUID', identifier: randomUUID(), status: 404 },
        { name: 'malformed UUID', identifier: 'invalid', status: 400 },
    ])('distinguishes an $name on partner and application reads and mutations', async ({ identifier, status }) => {
        const { partnerHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        for (const { path, headers, field, method, body } of [
            {
                path: `/admin/partners/${identifier}`,
                headers: fixture.adminHeaders,
                field: 'partnerId',
                method: 'GET',
                body: undefined,
            },
            {
                path: `/admin/partners/${identifier}`,
                headers: fixture.adminHeaders,
                field: 'partnerId',
                method: 'PATCH',
                body: { active: false },
            },
            {
                path: `/admin/partners/${identifier}/key/generate`,
                headers: fixture.adminHeaders,
                field: 'partnerId',
                method: 'POST',
                body: undefined,
            },
            { path: `/apps/${identifier}`, headers: partnerHeaders, field: 'appId', method: 'GET', body: undefined },
            {
                path: `/apps/${identifier}`,
                headers: partnerHeaders,
                field: 'appId',
                method: 'PATCH',
                body: { active: false },
            },
            {
                path: `/apps/${identifier}/key/generate`,
                headers: partnerHeaders,
                field: 'appId',
                method: 'POST',
                body: undefined,
            },
            {
                path: `/apps/${identifier}/key`,
                headers: partnerHeaders,
                field: 'appId',
                method: 'DELETE',
                body: undefined,
            },
        ]) {
            const expectedBody =
                status === 404
                    ? { message: 'Not found' }
                    : { message: 'Validation error', validationErrors: { [field]: ['Invalid UUID'] } }
            expectResponse(await fixture.request(method, path, body, headers), status, expectedBody)
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it('creates, lists and reads applications only for their owner and stores only application key digests', async () => {
        const { partner, apiKey: partnerApiKey } = await givenPartner(fixture)
        const partnerHeaders = givenApiKeyHeaders(partnerApiKey)
        const { apiKey: otherPartnerApiKey } = await givenPartner(fixture, { name: 'Other Partner' })
        await givenPartnerApplication(fixture, otherPartnerApiKey, 'Other Checkout')

        expectResponse(await fixture.request('GET', '/apps', undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { apps: [] },
        })
        const response = await fixture.request('POST', '/apps', { name: ' Checkout ' }, partnerHeaders)
        expectResponse(response, 200, {
            message: 'Ok',
            data: {
                application: {
                    id: expect.stringMatching(identifierPattern),
                    partnerId: partner.id,
                    name: 'Checkout',
                    active: true,
                    createdAt: expect.stringMatching(timestampPattern),
                },
                apiKey: expect.stringMatching(apiKeyPattern),
            },
        })
        expect(response.headers.get('cache-control')).toBe('no-store')
        const { application, apiKey } = response.body.data
        expect(await fixture.database.application.findUnique({ where: { id: application.id } })).toStrictEqual(
            givenStoredApplication(application),
        )
        expect(await fixture.database.apiKey.findMany({ where: { applicationId: application.id } })).toStrictEqual([
            givenStoredApiKey(partner.id, application.id, apiKey),
        ])
        expectResponse(await fixture.request('GET', '/apps', undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { apps: [application] },
        })
        expectResponse(await fixture.request('GET', `/apps/${application.id}`, undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { application },
        })
    })

    it('rejects an application owner override and an empty application patch without writes', async () => {
        const { application, partnerHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        expectResponse(
            await fixture.request('POST', '/apps', { name: 'Checkout', partnerId: randomUUID() }, partnerHeaders),
            400,
            {
                message: 'Validation error',
                validationErrors: { _root: ['Unrecognized key: "partnerId"'] },
            },
        )
        expectResponse(await fixture.request('PATCH', `/apps/${application.id}`, {}, partnerHeaders), 400, {
            message: 'Validation error',
            validationErrors: { _root: ['At least one field is required'] },
        })
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
    })

    it('rejects invalid partner updates and application names or owner overrides without writes', async () => {
        const { partner, application, partnerHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        for (const { method, path, body, headers, errors } of [
            {
                method: 'PATCH',
                path: `/admin/partners/${partner.id}`,
                body: { name: ' ', email: 'invalid', active: 'false' },
                headers: fixture.adminHeaders,
                errors: {
                    name: ['Too small: expected string to have >=1 characters'],
                    email: ['Invalid email address'],
                    active: ['Invalid input: expected boolean, received string'],
                },
            },
            {
                method: 'POST',
                path: '/apps',
                body: { name: ' ' },
                headers: partnerHeaders,
                errors: { name: ['Too small: expected string to have >=1 characters'] },
            },
            {
                method: 'PATCH',
                path: `/apps/${application.id}`,
                body: { name: ' ', active: 'false' },
                headers: partnerHeaders,
                errors: {
                    name: ['Too small: expected string to have >=1 characters'],
                    active: ['Invalid input: expected boolean, received string'],
                },
            },
            {
                method: 'PATCH',
                path: `/apps/${application.id}`,
                body: { active: false, partnerId: randomUUID() },
                headers: partnerHeaders,
                errors: { _root: ['Unrecognized key: "partnerId"'] },
            },
        ]) {
            expectResponse(await fixture.request(method, path, body, headers), 400, {
                message: 'Validation error',
                validationErrors: errors,
            })
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it.each(['application', 'management'])(
        'rejects a valid %s credential outside its scope without writes',
        async (scope) => {
            const { application, partnerHeaders, applicationHeaders } = await givenPartnerWithApplication(fixture)
            const records = await givenStoredRecords(fixture)
            const headers = scope === 'application' ? applicationHeaders : partnerHeaders
            const requests =
                scope === 'application'
                    ? [
                          { method: 'GET', path: '/apps', body: undefined },
                          { method: 'POST', path: '/apps', body: { name: 'Rejected Checkout' } },
                          { method: 'GET', path: `/apps/${application.id}`, body: undefined },
                          { method: 'PATCH', path: `/apps/${application.id}`, body: { active: false } },
                          { method: 'POST', path: `/apps/${application.id}/key/generate`, body: undefined },
                          { method: 'DELETE', path: `/apps/${application.id}/key`, body: undefined },
                      ]
                    : [
                          { method: 'GET', path: '/partner/config', body: undefined },
                          { method: 'PATCH', path: '/partner/config', body: { webhookSecret: 's'.repeat(32) } },
                          { method: 'POST', path: '/key/generate', body: undefined },
                      ]

            for (const { method, path, body } of requests) {
                expectResponse(await fixture.request(method, path, body, headers), 403, { message: 'Forbidden' })
            }
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        },
    )

    it.each<AuthenticationCase>([
        { name: 'missing', headers: {} },
        { name: 'malformed', headers: { 'x-api-key': 'invalid' } },
        { name: 'unknown', headers: { 'x-api-key': `slide_sk_${'0'.repeat(64)}` } },
    ])('rejects a $name key on every partner and application handler without writes', async ({ headers }) => {
        const { application } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        for (const { method, path, body } of [
            { method: 'POST', path: '/apps', body: { name: 'Rejected Checkout' } },
            { method: 'GET', path: '/apps', body: undefined },
            { method: 'GET', path: `/apps/${application.id}`, body: undefined },
            { method: 'PATCH', path: `/apps/${application.id}`, body: { active: false } },
            { method: 'POST', path: `/apps/${application.id}/key/generate`, body: undefined },
            { method: 'DELETE', path: `/apps/${application.id}/key`, body: undefined },
            { method: 'GET', path: '/partner/config', body: undefined },
            { method: 'PATCH', path: '/partner/config', body: { webhookSecret: 's'.repeat(32) } },
            { method: 'POST', path: '/key/generate', body: undefined },
        ]) {
            expectResponse(await fixture.request(method, path, body, headers), 401, { message: 'Unauthorised' })
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it('hides another partner application from reads, updates, rotation and revocation', async () => {
        const { application } = await givenPartnerWithApplication(fixture)
        const { apiKey } = await givenPartner(fixture, { name: 'Other Partner' })
        const records = await givenStoredRecords(fixture)
        const headers = givenApiKeyHeaders(apiKey)

        for (const { method, path, body } of [
            { method: 'GET', path: `/apps/${application.id}`, body: undefined },
            { method: 'PATCH', path: `/apps/${application.id}`, body: { active: false } },
            { method: 'POST', path: `/apps/${application.id}/key/generate`, body: undefined },
            { method: 'DELETE', path: `/apps/${application.id}/key`, body: undefined },
        ]) {
            expectResponse(await fixture.request(method, path, body, headers), 404, { message: 'Not found' })
        }
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
    })

    it('rejects both credential scopes for an inactive partner and restores them after reactivation', async () => {
        const { partner, application, partnerHeaders, applicationHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        expectResponse(
            await fixture.request('PATCH', `/admin/partners/${partner.id}`, { active: false }, fixture.adminHeaders),
            200,
            {
                message: 'Ok',
                data: { partner: { ...partner, active: false } },
            },
        )
        expectResponse(await fixture.request('GET', '/apps', undefined, partnerHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(await fixture.request('POST', '/apps', { name: 'Rejected Checkout' }, partnerHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(
            await fixture.request(
                'POST',
                `/admin/partners/${partner.id}/key/generate`,
                undefined,
                fixture.adminHeaders,
            ),
            403,
            {
                message: 'Forbidden',
            },
        )
        expectResponse(
            await fixture.request('PATCH', `/admin/partners/${partner.id}`, { active: true }, fixture.adminHeaders),
            200,
            {
                message: 'Ok',
                data: { partner },
            },
        )
        expectResponse(await fixture.request('GET', '/apps', undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { apps: [application] },
        })
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: givenApplicationConfiguration(application) },
        })
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
    })

    it('allows management of an inactive application and restores its existing key after reactivation', async () => {
        const { application, partnerHeaders, applicationHeaders } = await givenPartnerWithApplication(fixture)
        const apiKeys = await fixture.database.apiKey.findMany({ orderBy: { id: 'asc' } })
        const inactiveApplication = { ...application, name: 'Renamed Checkout', active: false }

        expectResponse(
            await fixture.request(
                'PATCH',
                `/apps/${application.id}`,
                { name: ' Renamed Checkout ', active: false },
                partnerHeaders,
            ),
            200,
            {
                message: 'Ok',
                data: { application: inactiveApplication },
            },
        )
        expectResponse(await fixture.request('GET', `/apps/${application.id}`, undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { application: inactiveApplication },
        })
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 403, {
            message: 'Forbidden',
        })
        expectResponse(
            await fixture.request('PATCH', '/partner/config', { webhookSecret: 's'.repeat(32) }, applicationHeaders),
            403,
            { message: 'Forbidden' },
        )
        expectResponse(await fixture.request('POST', '/key/generate', undefined, applicationHeaders), 403, {
            message: 'Forbidden',
        })
        const activeApplication = { ...inactiveApplication, active: true }
        expectResponse(
            await fixture.request('PATCH', `/apps/${application.id}`, { active: true }, partnerHeaders),
            200,
            {
                message: 'Ok',
                data: { application: activeApplication },
            },
        )
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: givenApplicationConfiguration(activeApplication) },
        })
        expect(await fixture.database.application.findUnique({ where: { id: application.id } })).toStrictEqual(
            givenStoredApplication(activeApplication),
        )
        expect(await fixture.database.apiKey.findMany({ orderBy: { id: 'asc' } })).toStrictEqual(apiKeys)
    })

    it('rotates the management key, rejects its predecessor and preserves the application key', async () => {
        const { partner, application, partnerApiKey, applicationApiKey, partnerHeaders, applicationHeaders } =
            await givenPartnerWithApplication(fixture)
        const applicationKey = await fixture.database.apiKey.findUnique({
            where: { digest: digestApiKey(applicationApiKey) },
        })
        const response = await fixture.request(
            'POST',
            `/admin/partners/${partner.id}/key/generate`,
            undefined,
            fixture.adminHeaders,
        )

        expectResponse(response, 200, { message: 'Ok', data: { apiKey: expect.stringMatching(apiKeyPattern) } })
        expect(response.headers.get('cache-control')).toBe('no-store')
        const apiKey = response.body.data.apiKey
        expect(apiKey).not.toBe(partnerApiKey)
        expectResponse(await fixture.request('GET', '/apps', undefined, partnerHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(await fixture.request('GET', '/apps', undefined, givenApiKeyHeaders(apiKey)), 200, {
            message: 'Ok',
            data: { apps: [application] },
        })
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: givenApplicationConfiguration(application) },
        })
        expect(
            await fixture.database.apiKey.findMany({
                where: { partnerId: partner.id, applicationId: null },
                orderBy: { active: 'asc' },
            }),
        ).toStrictEqual([
            givenStoredApiKey(partner.id, null, partnerApiKey, false),
            givenStoredApiKey(partner.id, null, apiKey),
        ])
        expect(
            await fixture.database.apiKey.findUnique({ where: { digest: digestApiKey(applicationApiKey) } }),
        ).toStrictEqual(applicationKey)
    })

    it('self-rotates an application key while keeping management and sibling application credentials valid', async () => {
        const { partner, application, partnerApiKey, applicationApiKey, partnerHeaders, applicationHeaders } =
            await givenPartnerWithApplication(fixture)
        const sibling = await givenPartnerApplication(fixture, partnerApiKey, 'Sibling Checkout')
        const otherKeys = await fixture.database.apiKey.findMany({
            where: { OR: [{ applicationId: null }, { applicationId: sibling.application.id }] },
            orderBy: { id: 'asc' },
        })
        const response = await fixture.request('POST', '/key/generate', undefined, applicationHeaders)

        expectResponse(response, 200, { message: 'Ok', data: { apiKey: expect.stringMatching(apiKeyPattern) } })
        expect(response.headers.get('cache-control')).toBe('no-store')
        const apiKey = response.body.data.apiKey
        expect(apiKey).not.toBe(applicationApiKey)
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(await fixture.request('POST', '/key/generate', undefined, applicationHeaders), 401, {
            message: 'Unauthorised',
        })
        expectResponse(await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(apiKey)), 200, {
            message: 'Ok',
            data: { config: givenApplicationConfiguration(application) },
        })
        expectResponse(
            await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(sibling.apiKey)),
            200,
            {
                message: 'Ok',
                data: { config: givenApplicationConfiguration(sibling.application) },
            },
        )
        expectResponse(await fixture.request('GET', `/apps/${application.id}`, undefined, partnerHeaders), 200, {
            message: 'Ok',
            data: { application },
        })
        expect(
            await fixture.database.apiKey.findMany({
                where: { applicationId: application.id },
                orderBy: { active: 'asc' },
            }),
        ).toStrictEqual([
            givenStoredApiKey(partner.id, application.id, applicationApiKey, false),
            givenStoredApiKey(partner.id, application.id, apiKey),
        ])
        expect(
            await fixture.database.apiKey.findMany({
                where: { OR: [{ applicationId: null }, { applicationId: sibling.application.id }] },
                orderBy: { id: 'asc' },
            }),
        ).toStrictEqual(otherKeys)
    })

    it.each([true, false])(
        'lets management rotate and revoke keys for an application with active %s',
        async (active) => {
            const {
                partner,
                application: originalApplication,
                partnerApiKey,
                applicationApiKey,
                partnerHeaders,
                applicationHeaders,
            } = await givenPartnerWithApplication(fixture)
            const application = { ...originalApplication, active }
            const sibling = await givenPartnerApplication(fixture, partnerApiKey, 'Sibling Checkout')
            const otherKeys = await fixture.database.apiKey.findMany({
                where: { OR: [{ applicationId: null }, { applicationId: sibling.application.id }] },
                orderBy: { id: 'asc' },
            })
            if (!active) {
                expectResponse(
                    await fixture.request('PATCH', `/apps/${application.id}`, { active }, partnerHeaders),
                    200,
                    { message: 'Ok', data: { application } },
                )
            }
            const response = await fixture.request(
                'POST',
                `/apps/${application.id}/key/generate`,
                undefined,
                partnerHeaders,
            )

            expectResponse(response, 200, { message: 'Ok', data: { apiKey: expect.stringMatching(apiKeyPattern) } })
            expect(response.headers.get('cache-control')).toBe('no-store')
            const apiKey = response.body.data.apiKey
            expect(apiKey).not.toBe(applicationApiKey)
            expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 401, {
                message: 'Unauthorised',
            })
            expectResponse(
                await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(apiKey)),
                active ? 200 : 403,
                active
                    ? { message: 'Ok', data: { config: givenApplicationConfiguration(application) } }
                    : { message: 'Forbidden' },
            )
            expect(
                await fixture.database.apiKey.findMany({
                    where: { applicationId: application.id },
                    orderBy: { active: 'asc' },
                }),
            ).toStrictEqual([
                givenStoredApiKey(partner.id, application.id, applicationApiKey, false),
                givenStoredApiKey(partner.id, application.id, apiKey),
            ])
            const revoked = await fixture.request('DELETE', `/apps/${application.id}/key`, undefined, partnerHeaders)
            expectResponse(revoked, 200, { message: 'Ok', data: {} })
            expect(revoked.headers.get('cache-control')).toBe('no-store')
            expectResponse(
                await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(apiKey)),
                401,
                {
                    message: 'Unauthorised',
                },
            )
            expectResponse(
                await fixture.request('DELETE', `/apps/${application.id}/key`, undefined, partnerHeaders),
                200,
                {
                    message: 'Ok',
                    data: {},
                },
            )
            expectResponse(await fixture.request('GET', `/apps/${application.id}`, undefined, partnerHeaders), 200, {
                message: 'Ok',
                data: { application },
            })
            expect(
                await fixture.database.apiKey.findUnique({ where: { digest: digestApiKey(applicationApiKey) } }),
            ).toStrictEqual(givenStoredApiKey(partner.id, application.id, applicationApiKey, false))
            expect(await fixture.database.apiKey.findUnique({ where: { digest: digestApiKey(apiKey) } })).toStrictEqual(
                givenStoredApiKey(partner.id, application.id, apiKey, false),
            )
            expect(await fixture.database.apiKey.count({ where: { applicationId: application.id } })).toBe(2)
            expect(await fixture.database.application.findUnique({ where: { id: application.id } })).toStrictEqual(
                givenStoredApplication(application),
            )
            expectResponse(
                await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(sibling.apiKey)),
                200,
                { message: 'Ok', data: { config: givenApplicationConfiguration(sibling.application) } },
            )
            expect(
                await fixture.database.apiKey.findMany({
                    where: { OR: [{ applicationId: null }, { applicationId: sibling.application.id }] },
                    orderBy: { id: 'asc' },
                }),
            ).toStrictEqual(otherKeys)
        },
    )

    it('persists encrypted webhook configuration, decrypts its secret and never returns secret fields', async () => {
        const { application, applicationHeaders, configuration, webhookSecret } = await givenWebhookApplication(fixture)
        const storedApplication = await fixture.database.application.findUniqueOrThrow({
            where: { id: application.id },
        })

        expect(storedApplication).toStrictEqual(
            givenStoredApplication(application, {
                collectionWebhookUrl: configuration.collectionWebhookUrl,
                payoutWebhookUrl: configuration.payoutWebhookUrl,
                webhookSecretEncrypted: expect.stringMatching(/^v1\.[A-Za-z0-9_-]+$/),
            }),
        )
        expect(storedApplication.webhookSecretEncrypted).not.toBe(webhookSecret)
        expect(decryptWebhookSecret(storedApplication.webhookSecretEncrypted!)).toBe(webhookSecret)
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: configuration },
        })
        expect(await fixture.database.outboxJob.findMany()).toStrictEqual([])
    })

    it('returns exact balances for each authenticated application and rejects an application override', async () => {
        const owner = await givenPartnerWithApplication(fixture)
        const other = await givenPartnerWithApplication(fixture)
        const collateral = (Number.MAX_SAFE_INTEGER - 1) / 100
        const reservedCollateral = 12.34
        await fixture.database.application.update({
            where: { id: owner.application.id },
            data: { collateral: BigInt(Number.MAX_SAFE_INTEGER) - 1n, reservedCollateral: 1234n },
        })
        const records = await givenStoredRecords(fixture)

        for (const { applicationHeaders, application, balances } of [
            { ...owner, balances: { collateral, reservedCollateral } },
            { ...other, balances: { collateral: 0, reservedCollateral: 0 } },
        ]) {
            expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
                message: 'Ok',
                data: { config: givenApplicationConfiguration(application, balances) },
            })
            expectResponse(
                await fixture.request(
                    'GET',
                    `/partner/config?applicationId=${other.application.id}`,
                    undefined,
                    applicationHeaders,
                ),
                400,
                {
                    message: 'Validation error',
                    validationErrors: { _root: ['Unrecognized key: "applicationId"'] },
                },
            )
            expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        }
    })

    it('preserves the encrypted secret during partial webhook changes and allows clearing both URLs', async () => {
        const { application, applicationHeaders, configuration, webhookSecret } = await givenWebhookApplication(fixture)
        const storedApplication = await fixture.database.application.findUniqueOrThrow({
            where: { id: application.id },
        })
        const collectionWebhookUrl = 'https://example.test/replaced-collections'

        expectResponse(
            await fixture.request('PATCH', '/partner/config', { collectionWebhookUrl }, applicationHeaders),
            200,
            {
                message: 'Ok',
                data: { config: { ...configuration, collectionWebhookUrl } },
            },
        )
        expect(await fixture.database.application.findUnique({ where: { id: application.id } })).toStrictEqual({
            ...storedApplication,
            collectionWebhookUrl,
        })
        expectResponse(
            await fixture.request(
                'PATCH',
                '/partner/config',
                {
                    collectionWebhookUrl: null,
                    payoutWebhookUrl: null,
                },
                applicationHeaders,
            ),
            200,
            {
                message: 'Ok',
                data: { config: { ...configuration, collectionWebhookUrl: null, payoutWebhookUrl: null } },
            },
        )
        const clearedApplication = await fixture.database.application.findUniqueOrThrow({
            where: { id: application.id },
        })
        expect(clearedApplication).toStrictEqual({
            ...storedApplication,
            collectionWebhookUrl: null,
            payoutWebhookUrl: null,
        })
        expect(decryptWebhookSecret(clearedApplication.webhookSecretEncrypted!)).toBe(webhookSecret)
    })

    it('replaces only the authenticated application webhook secret while preserving URLs and sibling configuration', async () => {
        const { application, partnerApiKey, applicationHeaders, configuration } = await givenWebhookApplication(fixture)
        const sibling = await givenPartnerApplication(fixture, partnerApiKey, 'Sibling Checkout')
        const records = await givenStoredRecords(fixture)
        const previousApplication = await fixture.database.application.findUniqueOrThrow({
            where: { id: application.id },
        })
        const webhookSecret = 't'.repeat(32)

        expectResponse(await fixture.request('PATCH', '/partner/config', { webhookSecret }, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: configuration },
        })
        const updatedApplication = await fixture.database.application.findUniqueOrThrow({
            where: { id: application.id },
        })
        expect(updatedApplication).toStrictEqual({
            ...previousApplication,
            webhookSecretEncrypted: expect.stringMatching(/^v1\.[A-Za-z0-9_-]+$/),
        })
        expect(updatedApplication.webhookSecretEncrypted).not.toBe(previousApplication.webhookSecretEncrypted)
        expect(decryptWebhookSecret(updatedApplication.webhookSecretEncrypted!)).toBe(webhookSecret)
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: configuration },
        })
        expectResponse(
            await fixture.request('GET', '/partner/config', undefined, givenApiKeyHeaders(sibling.apiKey)),
            200,
            { message: 'Ok', data: { config: givenApplicationConfiguration(sibling.application) } },
        )
        expect(await givenStoredRecords(fixture)).toStrictEqual({
            ...records,
            applications: records.applications.map((storedApplication) =>
                storedApplication.id === application.id ? updatedApplication : storedApplication,
            ),
        })
    })

    it.each([
        {
            name: 'insecure URL',
            body: { collectionWebhookUrl: 'http://example.test/changed', webhookSecret: 't'.repeat(32) },
            errors: { collectionWebhookUrl: ['Webhook URL must use HTTPS without credentials or fragments'] },
        },
        {
            name: 'short secret',
            body: { payoutWebhookUrl: 'https://example.test/changed', webhookSecret: 'short' },
            errors: { webhookSecret: ['Too small: expected string to have >=32 characters'] },
        },
        {
            name: 'application override',
            body: { webhookSecret: 't'.repeat(32), applicationId: randomUUID() },
            errors: { _root: ['Unrecognized key: "applicationId"'] },
        },
        { name: 'empty configuration', body: {}, errors: { _root: ['At least one field is required'] } },
    ])('rejects $name and preserves the entire previous webhook configuration', async ({ body, errors }) => {
        const { applicationHeaders, configuration } = await givenWebhookApplication(fixture)
        const records = await givenStoredRecords(fixture)

        expectResponse(await fixture.request('PATCH', '/partner/config', body, applicationHeaders), 400, {
            message: 'Validation error',
            validationErrors: errors,
        })
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: configuration },
        })
    })

    it('rolls back both webhook URLs when their first configuration omits a signing secret', async () => {
        const { application, applicationHeaders } = await givenPartnerWithApplication(fixture)
        const records = await givenStoredRecords(fixture)

        expectResponse(
            await fixture.request(
                'PATCH',
                '/partner/config',
                {
                    collectionWebhookUrl: 'https://example.test/collections',
                    payoutWebhookUrl: 'https://example.test/payouts',
                },
                applicationHeaders,
            ),
            400,
            {
                message: 'Validation error',
                validationErrors: { webhookSecret: ['Webhook secret is required when a webhook URL is configured'] },
            },
        )
        expect(await givenStoredRecords(fixture)).toStrictEqual(records)
        expectResponse(await fixture.request('GET', '/partner/config', undefined, applicationHeaders), 200, {
            message: 'Ok',
            data: { config: givenApplicationConfiguration(application) },
        })
    })
})
