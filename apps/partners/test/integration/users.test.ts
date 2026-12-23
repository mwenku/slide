import { NotFoundError, ServiceUnavailableError, digestApiKey } from '@slide/core'
import type { MtnBasicUserInfo, MtnClient } from '../../src/clients/mtn/mtnClient'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartnerApp } from './givenPartnerApp'
import { expectHandlerResponse, givenHandlerApplication, givenHandlerRecords } from './givenWebhookHandlers'

let fixture: PartnerApp

function givenUserInfo(): MtnBasicUserInfo {
    return {
        given_name: 'Mwelwa',
        family_name: 'Mwila',
        birthdate: '1990-01-01',
        locale: 'en_ZM',
        gender: 'male',
        status: 'ACTIVE',
    }
}

function givenUserInfoClient() {
    const getBasicUserInfo = jest.fn<
        ReturnType<MtnClient['getBasicUserInfo']>,
        Parameters<MtnClient['getBasicUserInfo']>
    >()
    fixture.mtnClient.getBasicUserInfo = getBasicUserInfo
    return getBasicUserInfo
}

beforeAll(async () => {
    fixture = await givenPartnerApp()
})

beforeEach(async () => {
    await fixture.reset()
})

afterAll(async () => {
    await fixture?.close()
})

describe('GET /users/:phoneNumber', () => {
    it.each([
        { phoneNumber: '260761234567', normalized: '260761234567' },
        { phoneNumber: '+260761234567', normalized: '260761234567' },
        { phoneNumber: '260961234567', normalized: '260961234567' },
        { phoneNumber: '+260961234567', normalized: '260961234567' },
    ])('returns the complete profile for $phoneNumber without writes', async ({ phoneNumber, normalized }) => {
        const { headers } = await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        const user = givenUserInfo()
        getBasicUserInfo.mockResolvedValueOnce(user)
        const records = await givenHandlerRecords(fixture)

        const response = await fixture.request('GET', `/users/${encodeURIComponent(phoneNumber)}`, undefined, headers)

        expectHandlerResponse(response, 200, {
            message: 'Ok',
            data: { operator: 'mtn', phoneNumber: normalized, user },
        })
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(getBasicUserInfo.mock.calls).toStrictEqual([[normalized]])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it('accepts an empty basic profile without adding fields', async () => {
        const { headers } = await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        getBasicUserInfo.mockResolvedValueOnce({})
        const records = await givenHandlerRecords(fixture)

        const response = await fixture.request('GET', '/users/260961234567', undefined, headers)

        expectHandlerResponse(response, 200, {
            message: 'Ok',
            data: { operator: 'mtn', phoneNumber: '260961234567', user: {} },
        })
        expect(response.headers.get('cache-control')).toBe('no-store')
        expect(getBasicUserInfo.mock.calls).toStrictEqual([['260961234567']])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it.each(['260751234567', '+260751234567', '260951234567', '+260951234567'])(
        'rejects unsupported operator %s before calling MTN',
        async (phoneNumber) => {
            const { headers } = await givenHandlerApplication(fixture)
            const getBasicUserInfo = givenUserInfoClient()
            const records = await givenHandlerRecords(fixture)

            const response = await fixture.request(
                'GET',
                `/users/${encodeURIComponent(phoneNumber)}`,
                undefined,
                headers,
            )

            expectHandlerResponse(response, 400, {
                message: 'Validation error',
                validationErrors: { phoneNumber: ['Unsupported mobile operator'] },
            })
            expect(getBasicUserInfo.mock.calls).toStrictEqual([])
            await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        },
    )

    it.each(['0961234567', '261961234567', '26096123456', '2609612345678', '++260961234567', '26096a234567'])(
        'rejects malformed phone number %s before calling MTN',
        async (phoneNumber) => {
            const { headers } = await givenHandlerApplication(fixture)
            const getBasicUserInfo = givenUserInfoClient()
            const records = await givenHandlerRecords(fixture)

            const response = await fixture.request(
                'GET',
                `/users/${encodeURIComponent(phoneNumber)}`,
                undefined,
                headers,
            )

            expectHandlerResponse(response, 400, {
                message: 'Validation error',
                validationErrors: { phoneNumber: ['Invalid string: must match pattern /^\\+?260\\d{9}$/'] },
            })
            expect(getBasicUserInfo.mock.calls).toStrictEqual([])
            await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
        },
    )

    it.each<{ name: string; headers: Record<string, string> }>([
        { name: 'missing', headers: {} },
        { name: 'malformed', headers: { 'x-api-key': 'invalid' } },
        { name: 'unknown', headers: { 'x-api-key': `slide_sk_${'f'.repeat(64)}` } },
    ])('rejects $name credentials without calling MTN or writing records', async ({ headers }) => {
        await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(await fixture.request('GET', '/users/260961234567', undefined, headers), 401, {
            message: 'Unauthorised',
        })
        expect(getBasicUserInfo.mock.calls).toStrictEqual([])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it('rejects a management key on the application route', async () => {
        const { partnerApiKey } = await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request('GET', '/users/260961234567', undefined, { 'x-api-key': partnerApiKey }),
            403,
            { message: 'Forbidden' },
        )
        expect(getBasicUserInfo.mock.calls).toStrictEqual([])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it.each([
        { inactive: 'key', status: 401, message: 'Unauthorised' },
        { inactive: 'partner', status: 401, message: 'Unauthorised' },
        { inactive: 'application', status: 403, message: 'Forbidden' },
    ])('rejects an inactive $inactive without calling MTN', async ({ inactive, status, message }) => {
        const account = await givenHandlerApplication(fixture)
        if (inactive === 'key') {
            await fixture.database.apiKey.update({
                where: { digest: digestApiKey(account.apiKey) },
                data: { active: false },
            })
        } else if (inactive === 'partner') {
            await fixture.database.partner.update({ where: { id: account.partner.id }, data: { active: false } })
        } else {
            await fixture.database.application.update({
                where: { id: account.application.id },
                data: { active: false },
            })
        }
        const getBasicUserInfo = givenUserInfoClient()
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(await fixture.request('GET', '/users/260961234567', undefined, account.headers), status, {
            message,
        })
        expect(getBasicUserInfo.mock.calls).toStrictEqual([])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it.each([
        { error: new NotFoundError(), status: 404, message: 'Not found' },
        {
            error: new ServiceUnavailableError('mtn user information request failed'),
            status: 503,
            message: 'mtn user information request failed',
        },
    ])('returns the safe domain error for HTTP $status without writes', async ({ error, status, message }) => {
        const { headers } = await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        getBasicUserInfo.mockRejectedValueOnce(error)
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(await fixture.request('GET', '/users/260961234567', undefined, headers), status, {
            message,
        })
        expect(getBasicUserInfo.mock.calls).toStrictEqual([['260961234567']])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })

    it('rejects unknown query parameters before calling MTN', async () => {
        const { headers } = await givenHandlerApplication(fixture)
        const getBasicUserInfo = givenUserInfoClient()
        const records = await givenHandlerRecords(fixture)

        expectHandlerResponse(
            await fixture.request('GET', '/users/260961234567?unexpected=true', undefined, headers),
            400,
            {
                message: 'Validation error',
                validationErrors: { _root: ['Unrecognized key: "unexpected"'] },
            },
        )
        expect(getBasicUserInfo.mock.calls).toStrictEqual([])
        await expect(givenHandlerRecords(fixture)).resolves.toStrictEqual(records)
    })
})
