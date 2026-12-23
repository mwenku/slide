import { NotFoundError, ValidationError } from '@slide/core'
import { expectAdminError } from '../admin/givenAdmin'
import { givenAirtelClient, givenAirtelHeaders, givenAirtelTokenRequest } from './givenAirtelClient'
import { expectOperatorTokenError, givenOperatorTokenResponse } from './givenOperatorToken'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

function givenUserInfoResponse(data: Record<string, unknown> = {}, status: Record<string, unknown> = {}) {
    return new Response(
        JSON.stringify({
            data: { msisdn: '977123456', ...data },
            status: { code: '200', success: true, result_code: 'fixture-success', message: 'Success', ...status },
        }),
    )
}

it.each(['977123456', '260977123456', '+260977123456'])(
    'queries a national MSISDN and maps verified returned number %s',
    async (msisdn) => {
        const { client, dependencies } = givenAirtelClient()
        dependencies.fetch.mockResolvedValueOnce(givenOperatorTokenResponse()).mockResolvedValueOnce(
            givenUserInfoResponse({
                msisdn,
                first_name: 'Fixture',
                last_name: 'Customer',
                grade: 'fixture-grade',
                is_barred: false,
                is_pin_set: true,
                registration: { status: 'REGISTERED' },
            }),
        )

        await expect(client.getBasicUserInfo('260977123456')).resolves.toStrictEqual({
            given_name: 'Fixture',
            family_name: 'Customer',
            status: 'REGISTERED',
            grade: 'fixture-grade',
            is_barred: false,
            is_pin_set: true,
        })
        expect(dependencies.fetch.mock.calls).toStrictEqual([
            givenAirtelTokenRequest(),
            [
                'https://openapiuat.airtel.co.zm/standard/v1/users/977123456',
                {
                    method: 'GET',
                    headers: givenAirtelHeaders(),
                    redirect: 'error',
                    cache: 'no-store',
                    signal: expect.any(AbortSignal),
                },
            ],
        ])
    },
)

it('preserves absent KYC metadata without inventing a profile', async () => {
    const { client, dependencies } = givenAirtelClient()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(givenUserInfoResponse())

    await expect(client.getBasicUserInfo('260977123456')).resolves.toStrictEqual({})
})

it.each([
    { data: { msisdn: '977000000' }, status: {} },
    { data: { msisdn: undefined }, status: {} },
    { data: { msisdn: 977123456 }, status: {} },
    { data: { first_name: 123 }, status: {} },
    { data: { is_barred: 'false' }, status: {} },
    { data: {}, status: { success: false } },
    { data: {}, status: { code: '500' } },
])('rejects mismatched or unsuccessful KYC responses %j', async ({ data, status }) => {
    const { client, dependencies } = givenAirtelClient()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(givenUserInfoResponse(data, status))

    await expectOperatorTokenError(client.getBasicUserInfo('260977123456'), 'airtel user information request failed')
})

it.each(['977123456', '+260977123456', '26097712345', 'invalid'])(
    'rejects non-normalized input %s before fetching',
    async (phoneNumber) => {
        const { client, dependencies } = givenAirtelClient()

        await expectAdminError(
            client.getBasicUserInfo(phoneNumber),
            new ValidationError({ _root: ['Invalid string: must match pattern /^260\\d{9}$/'] }),
        )
        expect(dependencies.fetch).not.toHaveBeenCalled()
    },
)

it('preserves a missing Airtel customer response', async () => {
    const { client, dependencies } = givenAirtelClient()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockResolvedValueOnce(new Response(null, { status: 404 }))

    await expectAdminError(client.getBasicUserInfo('260977123456'), new NotFoundError())
})

it('keeps a failed KYC transport response unavailable', async () => {
    const { client, dependencies } = givenAirtelClient()
    dependencies.fetch
        .mockResolvedValueOnce(givenOperatorTokenResponse())
        .mockRejectedValueOnce(new Error('fixture-private-provider-error'))

    await expectOperatorTokenError(client.getBasicUserInfo('260977123456'), 'airtel user information request failed')
})
