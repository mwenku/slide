import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { AdminGuard, ApplicationGuard, digestApiKey, PartnerGuard } from '../../src/auth'
import type { Database } from '../../src/database'
import { givenContext } from './givenContext'

jest.mock('../../src/database', () => ({ Database: class {} }))

const partnerApiKey = `slide_sk_${'a'.repeat(64)}`
const expectedApiKeyLookup = {
    where: { digest: '7f7d9bf9d39a42d6ce1a3fbac7d99e8c0e43a6352487c638edca226104abeb6c' },
    include: { partner: true, application: true },
}

function givenGuard(guardType: typeof PartnerGuard | typeof ApplicationGuard) {
    const findApiKey = jest.fn()
    const database = { apiKey: { findUnique: findApiKey } } as unknown as Database

    return { guard: new guardType(database), findApiKey }
}

function givenApiKeyContext(credential?: string) {
    const { context, request } = givenContext(credential)

    return { context, request: request as typeof request & { applicationId?: string; apiKeyId?: string } }
}

function givenApiKey({ active = true, partnerActive = true } = {}) {
    return {
        id: 'api-key-id',
        partnerId: 'partner-id',
        applicationId: null,
        active,
        partner: { active: partnerActive },
        application: null,
    }
}

function givenApplicationApiKey({ applicationActive = true, applicationPartnerId = 'partner-id' } = {}) {
    return {
        ...givenApiKey(),
        applicationId: 'application-id',
        application: { active: applicationActive, partnerId: applicationPartnerId },
    }
}

function givenUnauthorizedException() {
    return expect.objectContaining({
        constructor: UnauthorizedException,
        status: 401,
        response: { code: 'UNAUTHORIZED' },
    })
}

function givenForbiddenException() {
    return expect.objectContaining({
        constructor: ForbiddenException,
        status: 403,
        response: { code: 'FORBIDDEN' },
    })
}

function givenUnconfiguredException() {
    return expect.objectContaining({
        constructor: ServiceUnavailableException,
        status: 503,
        response: { code: 'ADMIN_NOT_CONFIGURED' },
    })
}

describe('AdminGuard', () => {
    const adminApiKey = 'a'.repeat(32)
    let originalAdminApiKey: string | undefined

    beforeEach(() => {
        originalAdminApiKey = process.env.ADMIN_API_KEY
    })

    afterEach(() => {
        if (originalAdminApiKey === undefined) {
            delete process.env.ADMIN_API_KEY
            return
        }
        process.env.ADMIN_API_KEY = originalAdminApiKey
    })

    it('rejects an absent admin configuration before reading authorization', () => {
        delete process.env.ADMIN_API_KEY
        const { context, request } = givenContext(`Bearer ${adminApiKey}`)
        const adminGuard = new AdminGuard()

        expect(() => adminGuard.canActivate(context)).toThrow(givenUnconfiguredException())
        expect(request.get.mock.calls).toStrictEqual([])
    })

    it.each(['', 'a'.repeat(31)])('rejects a short admin configuration %p', (configuration) => {
        process.env.ADMIN_API_KEY = configuration
        const { context, request } = givenContext(`Bearer ${configuration}`)
        const adminGuard = new AdminGuard()

        expect(() => adminGuard.canActivate(context)).toThrow(givenUnconfiguredException())
        expect(request.get.mock.calls).toStrictEqual([])
    })

    it.each([adminApiKey, 'a'.repeat(33)])('accepts the exact bearer token for configuration %p', (configuration) => {
        process.env.ADMIN_API_KEY = configuration
        const { context, request } = givenContext(`Bearer ${configuration}`)
        const adminGuard = new AdminGuard()

        expect(adminGuard.canActivate(context)).toBe(true)
        expect(request.get.mock.calls).toStrictEqual([['authorization']])
        expect(request.partnerId).toBeUndefined()
    })

    it.each([
        undefined,
        '',
        adminApiKey,
        `Basic ${adminApiKey}`,
        `bearer ${adminApiKey}`,
        'Bearer ',
        `Bearer ${'b'.repeat(32)}`,
        `Bearer ${'a'.repeat(31)}`,
        `Bearer ${'a'.repeat(33)}`,
        ` Bearer ${adminApiKey}`,
        `Bearer ${adminApiKey} `,
    ])('rejects invalid admin authorization %p', (authorization) => {
        process.env.ADMIN_API_KEY = adminApiKey
        const { context, request } = givenContext(authorization)
        const adminGuard = new AdminGuard()

        expect(() => adminGuard.canActivate(context)).toThrow(givenUnauthorizedException())
        expect(request.get.mock.calls).toStrictEqual([['authorization']])
        expect(request.partnerId).toBeUndefined()
    })
})

describe.each([
    { description: 'PartnerGuard', guardType: PartnerGuard },
    { description: 'ApplicationGuard', guardType: ApplicationGuard },
])('$description credentials', ({ guardType }) => {
    it.each([
        undefined,
        '',
        'a'.repeat(64),
        `wrong_sk_${'a'.repeat(64)}`,
        `slide_sk_${'A'.repeat(64)}`,
        `slide_sk_${'g'.repeat(64)}`,
        `slide_sk_${'a'.repeat(63)}`,
        `slide_sk_${'a'.repeat(65)}`,
        ` ${partnerApiKey}`,
        `${partnerApiKey} `,
        `${partnerApiKey}\n`,
        `${partnerApiKey}\r`,
    ])('rejects invalid credentials %p without reading the database', async (credential) => {
        const { context, request } = givenApiKeyContext(credential)
        const { guard, findApiKey } = givenGuard(guardType)

        await expect(guard.canActivate(context)).rejects.toThrow(givenUnauthorizedException())
        expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
        expect(findApiKey.mock.calls).toStrictEqual([])
        expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
            undefined,
            undefined,
            undefined,
        ])
    })

    it.each([
        { description: 'unknown key', storedApiKey: null },
        { description: 'inactive key', storedApiKey: givenApiKey({ active: false }) },
        { description: 'inactive partner', storedApiKey: givenApiKey({ partnerActive: false }) },
        { description: 'inactive application key', storedApiKey: { ...givenApplicationApiKey(), active: false } },
        {
            description: 'inactive application partner',
            storedApiKey: { ...givenApplicationApiKey(), partner: { active: false } },
        },
    ])('rejects an $description', async ({ storedApiKey }) => {
        const { context, request } = givenApiKeyContext(partnerApiKey)
        const { guard, findApiKey } = givenGuard(guardType)
        findApiKey.mockResolvedValueOnce(storedApiKey)

        await expect(guard.canActivate(context)).rejects.toThrow(givenUnauthorizedException())
        expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
        expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
        expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
            undefined,
            undefined,
            undefined,
        ])
    })

    it('propagates a database failure without changing existing request identifiers', async () => {
        const { context, request } = givenApiKeyContext(partnerApiKey)
        const { guard, findApiKey } = givenGuard(guardType)
        const databaseError = new Error('API key lookup failed')
        request.partnerId = 'previous-partner-id'
        request.applicationId = 'previous-application-id'
        request.apiKeyId = 'previous-api-key-id'
        findApiKey.mockRejectedValueOnce(databaseError)

        await expect(guard.canActivate(context)).rejects.toBe(databaseError)
        expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
        expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
        expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
            'previous-partner-id',
            'previous-application-id',
            'previous-api-key-id',
        ])
    })
})

describe('PartnerGuard', () => {
    it.each([givenApplicationApiKey(), { ...givenApplicationApiKey(), application: null }])(
        'forbids an application-scoped key %p',
        async (storedApiKey) => {
            const { context, request } = givenApiKeyContext(partnerApiKey)
            const { guard, findApiKey } = givenGuard(PartnerGuard)
            findApiKey.mockResolvedValueOnce(storedApiKey)

            await expect(guard.canActivate(context)).rejects.toThrow(givenForbiddenException())
            expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
            expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
            expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
                undefined,
                undefined,
                undefined,
            ])
        },
    )

    it('accepts an active management key and partner and assigns only the partner ID', async () => {
        const { context, request } = givenApiKeyContext(partnerApiKey)
        const { guard, findApiKey } = givenGuard(PartnerGuard)
        findApiKey.mockResolvedValueOnce(givenApiKey())

        await expect(guard.canActivate(context)).resolves.toBe(true)
        expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
        expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
        expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
            'partner-id',
            undefined,
            undefined,
        ])
    })
})

describe('ApplicationGuard', () => {
    it.each([
        { description: 'management key', storedApiKey: givenApiKey() },
        {
            description: 'management key with an application relation',
            storedApiKey: { ...givenApplicationApiKey(), applicationId: null },
        },
        { description: 'missing application', storedApiKey: { ...givenApplicationApiKey(), application: null } },
        { description: 'inactive application', storedApiKey: givenApplicationApiKey({ applicationActive: false }) },
        {
            description: 'application owned by another partner',
            storedApiKey: givenApplicationApiKey({ applicationPartnerId: 'other-partner-id' }),
        },
    ])('forbids a $description without assigning request identifiers', async ({ storedApiKey }) => {
        const { context, request } = givenApiKeyContext(partnerApiKey)
        const { guard, findApiKey } = givenGuard(ApplicationGuard)
        findApiKey.mockResolvedValueOnce(storedApiKey)

        await expect(guard.canActivate(context)).rejects.toThrow(givenForbiddenException())
        expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
        expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
        expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
            undefined,
            undefined,
            undefined,
        ])
    })

    it.each(['api-key-id', 'rotated-api-key-id'])(
        'accepts an active runtime key %s and assigns its identifiers',
        async (apiKeyId) => {
            const { context, request } = givenApiKeyContext(partnerApiKey)
            const { guard, findApiKey } = givenGuard(ApplicationGuard)
            findApiKey.mockResolvedValueOnce({ ...givenApplicationApiKey(), id: apiKeyId })

            await expect(guard.canActivate(context)).resolves.toBe(true)
            expect(request.get.mock.calls).toStrictEqual([['x-api-key']])
            expect(findApiKey.mock.calls).toStrictEqual([[expectedApiKeyLookup]])
            expect([request.partnerId, request.applicationId, request.apiKeyId]).toStrictEqual([
                'partner-id',
                'application-id',
                apiKeyId,
            ])
        },
    )
})

describe('digestApiKey', () => {
    const expectedDigest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'

    it('returns the exact SHA-256 digest consistently', () => {
        expect(digestApiKey('abc')).toBe(expectedDigest)
        expect(digestApiKey('abc')).toBe(expectedDigest)
    })

    it('returns a different exact digest when the key changes', () => {
        const changedApiKeyDigest = digestApiKey('abcd')

        expect(changedApiKeyDigest).toBe('88d4266fd4e6338d13b845fcf289579d209c897823b9217da3e161936f031589')
        expect(changedApiKeyDigest).not.toBe(expectedDigest)
    })
})
