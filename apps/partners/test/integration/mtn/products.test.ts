import type { PaymentType } from '@slide/core'
import { ServiceUnavailableError } from '@slide/core'
import { expectMtnError, givenMtnSandbox, givenMtnSandboxClient, givenMtnTokenUrl } from './givenMtnSandbox'

describe('MTN sandbox product isolation', () => {
    let collectionFixture: Awaited<ReturnType<typeof givenMtnSandbox>>
    let payoutFixture: Awaited<ReturnType<typeof givenMtnSandbox>>

    beforeAll(async () => {
        collectionFixture = await givenMtnSandbox('collection')
        payoutFixture = await givenMtnSandbox('payout')
    })

    it.each<PaymentType>(['collection', 'payout'])('invalidates only the %s product token', async (type) => {
        const otherType = type === 'collection' ? 'payout' : 'collection'
        const { client, requests } = givenMtnSandboxClient({
            ...collectionFixture.params,
            payout: payoutFixture.params.payout,
        })
        const accessToken = await client.getAccessToken(type)
        const otherAccessToken = await client.getAccessToken(otherType)

        expect((await client.getAccessToken(type)) === accessToken).toBe(true)
        expect(client.invalidateAccessToken(type)).toBeUndefined()
        expect((await client.getAccessToken(otherType)) === otherAccessToken).toBe(true)
        expect(requests).toStrictEqual([givenMtnTokenUrl(type), givenMtnTokenUrl(otherType)])
        const refreshedAccessToken = await client.getAccessToken(type)

        expect(typeof refreshedAccessToken === 'string' && refreshedAccessToken.length > 0).toBe(true)
        expect((await client.getAccessToken(type)) === refreshedAccessToken).toBe(true)
        expect(requests).toStrictEqual([givenMtnTokenUrl(type), givenMtnTokenUrl(otherType), givenMtnTokenUrl(type)])
    })

    it.each<PaymentType>(['collection', 'payout'])(
        'keeps the %s cache isolated from failed authentication for the other product',
        async (type) => {
            const otherType = type === 'collection' ? 'payout' : 'collection'
            const params = { ...collectionFixture.params, payout: payoutFixture.params.payout }
            const { client, requests } = givenMtnSandboxClient({
                ...params,
                [otherType]: { ...params[otherType]!, credential: 'invalid-sandbox-credential' },
            })
            const accessToken = await client.getAccessToken(type)

            await expectMtnError(
                client.getAccessToken(otherType),
                new ServiceUnavailableError('mtn authentication failed'),
            )
            expect(client.invalidateAccessToken(otherType)).toBeUndefined()

            expect((await client.getAccessToken(type)) === accessToken).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type), givenMtnTokenUrl(otherType)])
        },
    )
})
