import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common'
import { AdminGuard, ApplicationGuard, PartnerGuard } from '../../src/auth'
import type { Database } from '../../src/database'
import { logger } from '../../src/logger'
import { givenContext } from './givenContext'

jest.mock('../../src/database', () => ({ Database: class {} }))
jest.mock('../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const originalAdminApiKey = process.env.ADMIN_API_KEY

function givenAuthenticationLogs() {
    const log = jest.fn()
    const debug = jest.fn()
    const warn = jest.fn()
    logger.log = log
    logger.debug = debug
    logger.warn = warn
    return { log, debug, warn }
}

function givenGuard(type: typeof PartnerGuard | typeof ApplicationGuard) {
    const logs = givenAuthenticationLogs()
    const findUnique = jest.fn()
    const guard = new type({ apiKey: { findUnique } } as unknown as Database)
    const { context } = givenContext(`slide_sk_${'a'.repeat(64)}`)
    return { guard, context, findUnique, ...logs }
}

afterEach(() => {
    if (originalAdminApiKey === undefined) {
        delete process.env.ADMIN_API_KEY
        return
    }
    process.env.ADMIN_API_KEY = originalAdminApiKey
})

describe('authentication flow logging', () => {
    it('records accepted partner management authentication without recording its key', async () => {
        const { guard, context, findUnique, log, debug, warn } = givenGuard(PartnerGuard)
        findUnique.mockResolvedValueOnce({
            partnerId: 'partner-123',
            applicationId: null,
            active: true,
            partner: { active: true },
        })

        await expect(guard.canActivate(context)).resolves.toBe(true)

        expect(debug.mock.calls).toStrictEqual([[{ message: 'Looking up partner API key' }]])
        expect(log.mock.calls).toStrictEqual([
            [{ message: 'Partner management authentication accepted', partnerId: 'partner-123' }],
        ])
        expect(warn.mock.calls).toStrictEqual([])
    })

    it('records the rejected management flow for an application credential', async () => {
        const { guard, context, findUnique, warn } = givenGuard(PartnerGuard)
        findUnique.mockResolvedValueOnce({
            partnerId: 'partner-123',
            applicationId: 'application-123',
            active: true,
            partner: { active: true },
        })

        await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException)

        expect(warn.mock.calls).toStrictEqual([
            [{ message: 'Rejecting application API key for partner management', partnerId: 'partner-123' }],
        ])
    })

    it('records accepted application authentication using identifiers only', async () => {
        const { guard, context, findUnique, log, debug, warn } = givenGuard(ApplicationGuard)
        findUnique.mockResolvedValueOnce({
            id: 'key-123',
            partnerId: 'partner-123',
            applicationId: 'application-123',
            active: true,
            partner: { active: true },
            application: { active: true, partnerId: 'partner-123' },
        })

        await expect(guard.canActivate(context)).resolves.toBe(true)

        expect(debug.mock.calls).toStrictEqual([[{ message: 'Looking up partner API key' }]])
        expect(log.mock.calls).toStrictEqual([
            [
                {
                    message: 'Application authentication accepted',
                    partnerId: 'partner-123',
                    applicationId: 'application-123',
                },
            ],
        ])
        expect(warn.mock.calls).toStrictEqual([])
    })

    it('records the rejected application ownership flow', async () => {
        const { guard, context, findUnique, warn } = givenGuard(ApplicationGuard)
        findUnique.mockResolvedValueOnce({
            partnerId: 'partner-123',
            applicationId: 'application-123',
            active: true,
            partner: { active: true },
            application: { active: false, partnerId: 'partner-123' },
        })

        await expect(guard.canActivate(context)).rejects.toBeInstanceOf(ForbiddenException)

        expect(warn.mock.calls).toStrictEqual([
            [{ message: 'Rejecting application API key ownership or active state', partnerId: 'partner-123' }],
        ])
    })

    it('records accepted admin authentication without recording authorization', () => {
        const { log, warn } = givenAuthenticationLogs()
        process.env.ADMIN_API_KEY = 'a'.repeat(32)
        const { context } = givenContext(`Bearer ${process.env.ADMIN_API_KEY}`)

        expect(new AdminGuard().canActivate(context)).toBe(true)

        expect(log.mock.calls).toStrictEqual([[{ message: 'Admin authentication accepted' }]])
        expect(warn.mock.calls).toStrictEqual([])
    })

    it('records unconfigured admin authentication before inspecting credentials', () => {
        const { warn } = givenAuthenticationLogs()
        delete process.env.ADMIN_API_KEY
        const { context, request } = givenContext('private-authorization')

        expect(() => new AdminGuard().canActivate(context)).toThrow(ServiceUnavailableException)

        expect(warn.mock.calls).toStrictEqual([
            [{ message: 'Rejecting admin authentication because it is not configured' }],
        ])
        expect(request.get.mock.calls).toStrictEqual([])
    })
})
