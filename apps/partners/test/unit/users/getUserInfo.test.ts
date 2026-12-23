import { NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { getUserInfo } from '../../../src/handlers/users/getUserInfo'
import { expectUserInfoError, givenMtnBasicUserInfo, givenUserInfoClient } from './givenUserInfo'

describe('getUserInfo', () => {
    it.each(['260571234567', '+260571234567', '260771234567', '+260771234567', '260971234567', '+260971234567'])(
        'routes %s to Airtel without calling MTN',
        async (phoneNumber) => {
            const client = givenUserInfoClient()
            const airtelClient = givenUserInfoClient()
            const user = { given_name: 'Example', family_name: 'Customer', status: 'ACTIVE' }
            airtelClient.getBasicUserInfo.mockResolvedValueOnce(user)

            await expect(getUserInfo(phoneNumber, client, airtelClient)).resolves.toStrictEqual({
                message: 'Ok',
                data: { operator: 'airtel', phoneNumber: phoneNumber.replace(/^\+/, ''), user },
            })
            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
            expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([[phoneNumber.replace(/^\+/, '')]])
        },
    )

    it.each([
        { phoneNumber: '+260571234567', error: new NotFoundError() },
        { phoneNumber: '+260571234567', error: new ServiceUnavailableError('airtel user information request failed') },
        { phoneNumber: '+260971234567', error: new NotFoundError() },
        { phoneNumber: '+260971234567', error: new ServiceUnavailableError('airtel user information request failed') },
    ])(
        'preserves Airtel failure $error for $phoneNumber without falling back to MTN',
        async ({ phoneNumber, error }) => {
            const client = givenUserInfoClient()
            const airtelClient = givenUserInfoClient()
            airtelClient.getBasicUserInfo.mockRejectedValueOnce(error)

            await expect(getUserInfo(phoneNumber, client, airtelClient)).rejects.toBe(error)

            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
            expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([[phoneNumber.replace(/^\+/, '')]])
        },
    )
    it.each([
        { phoneNumber: '260761234567', normalized: '260761234567' },
        { phoneNumber: '+260761234567', normalized: '260761234567' },
        { phoneNumber: '260961234567', normalized: '260961234567' },
        { phoneNumber: '+260961234567', normalized: '260961234567' },
        { phoneNumber: '260760000000', normalized: '260760000000' },
        { phoneNumber: '260769999999', normalized: '260769999999' },
        { phoneNumber: '260960000000', normalized: '260960000000' },
        { phoneNumber: '260969999999', normalized: '260969999999' },
    ])('normalizes and routes $phoneNumber to MTN', async ({ phoneNumber, normalized }) => {
        const client = givenUserInfoClient()
        const airtelClient = givenUserInfoClient()
        const user = givenMtnBasicUserInfo()
        client.getBasicUserInfo.mockResolvedValueOnce(user)

        await expect(getUserInfo(phoneNumber, client, airtelClient)).resolves.toStrictEqual({
            message: 'Ok',
            data: { operator: 'mtn', phoneNumber: normalized, user },
        })
        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([[normalized]])
    })

    it('returns an empty valid provider profile', async () => {
        const client = givenUserInfoClient()
        const airtelClient = givenUserInfoClient()
        client.getBasicUserInfo.mockResolvedValueOnce({})

        await expect(getUserInfo('+260961234567', client, airtelClient)).resolves.toStrictEqual({
            message: 'Ok',
            data: { operator: 'mtn', phoneNumber: '260961234567', user: {} },
        })
        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([['260961234567']])
    })

    it.each(['260751234567', '260951234567', '260001234567'])(
        'rejects unsupported operator %s without calling MTN',
        async (phoneNumber) => {
            const client = givenUserInfoClient()
            const airtelClient = givenUserInfoClient()

            await expectUserInfoError(
                getUserInfo(phoneNumber, client, airtelClient),
                new ValidationError({ phoneNumber: ['Unsupported mobile operator'] }),
            )

            expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        '',
        '0961234567',
        '261961234567',
        '26057123456',
        '+26057123456',
        '2605712345678',
        '+2605712345678',
        '26057a234567',
        '+26057a234567',
        '26096123456',
        '2609612345678',
        '++260961234567',
        '26096a234567',
    ])('rejects malformed number %p without calling MTN', async (phoneNumber) => {
        const client = givenUserInfoClient()
        const airtelClient = givenUserInfoClient()

        await expectUserInfoError(
            getUserInfo(phoneNumber, client, airtelClient),
            new ValidationError({ phoneNumber: ['Invalid string: must match pattern /^\\+?260\\d{9}$/'] }),
        )

        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
    })

    it.each(['260961234567\n', '+260761234567\r'])(
        'rejects a trailing line ending in %p without calling MTN',
        async (phoneNumber) => {
            const client = givenUserInfoClient()
            const airtelClient = givenUserInfoClient()

            await expectUserInfoError(
                getUserInfo(phoneNumber, client, airtelClient),
                new ValidationError({
                    phoneNumber: ['Invalid string: must match pattern /^\\+?260\\d{9}$/', 'Invalid input'],
                }),
            )

            expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
            expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
        },
    )

    it.each([
        { phoneNumber: undefined, received: 'undefined' },
        { phoneNumber: null, received: 'null' },
        { phoneNumber: 260961234567, received: 'number' },
        { phoneNumber: true, received: 'boolean' },
        { phoneNumber: {}, received: 'object' },
        { phoneNumber: ['260961234567'], received: 'array' },
    ])('rejects a $received phone number without coercion or MTN calls', async ({ phoneNumber, received }) => {
        const client = givenUserInfoClient()
        const airtelClient = givenUserInfoClient()

        await expectUserInfoError(
            getUserInfo(phoneNumber, client, airtelClient),
            new ValidationError({ phoneNumber: [`Invalid input: expected string, received ${received}`] }),
        )

        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([])
    })

    it.each([
        new NotFoundError(),
        new ServiceUnavailableError('mtn user information request failed'),
        new Error('failure'),
    ])('propagates provider failure %p', async (error) => {
        const client = givenUserInfoClient()
        const airtelClient = givenUserInfoClient()
        client.getBasicUserInfo.mockRejectedValueOnce(error)

        await expect(getUserInfo('+260761234567', client, airtelClient)).rejects.toBe(error)

        expect(airtelClient.getBasicUserInfo.mock.calls).toStrictEqual([])
        expect(client.getBasicUserInfo.mock.calls).toStrictEqual([['260761234567']])
    })
})
