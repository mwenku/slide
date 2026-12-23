import type { PaymentType } from '@slide/core'
import { ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { MtnPaymentInput, MtnPaymentStatus } from '../../../src/clients/mtn/mtnClient'
import {
    expectMtnError,
    givenMtnPayment,
    givenMtnSandbox,
    givenMtnSandboxClient,
    givenMtnTokenUrl,
    waitForMtnPayment,
} from './givenMtnSandbox'

function expectMtnPayment(
    payment: MtnPaymentStatus,
    input: MtnPaymentInput,
    type: PaymentType,
    status: MtnPaymentStatus['status'],
) {
    expect({
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        externalId: payment.externalId,
        accountHolder: type === 'collection' ? payment.payer : payment.payee,
    }).toStrictEqual({
        status,
        amount: input.amount,
        currency: input.currency,
        externalId: input.externalId,
        accountHolder: { partyIdType: 'MSISDN', partyId: input.phoneNumber },
    })
}

export function mtnSandboxContract(type: PaymentType) {
    describe(`MTN sandbox ${type}`, () => {
        let fixture: Awaited<ReturnType<typeof givenMtnSandbox>>

        beforeAll(async () => {
            fixture = await givenMtnSandbox(type)
        })

        it('authenticates provisioned sandbox credentials and reuses the access token', async () => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)
            const accessToken = await client.getAccessToken(type)

            expect(typeof accessToken === 'string' && accessToken.length > 0).toBe(true)
            expect((await client.getAccessToken(type)) === accessToken).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
        })

        it('rejects incorrect sandbox credentials with a sanitized error', async () => {
            await expectMtnError(
                fixture.invalidClient.getAccessToken(type),
                new ServiceUnavailableError('mtn authentication failed'),
            )
        })

        it('rejects an unconfigured product without borrowing configured credentials', async () => {
            const otherType = type === 'collection' ? 'payout' : 'collection'
            const { client, requests } = givenMtnSandboxClient(fixture.params)

            await expectMtnError(
                client.getAccessToken(otherType),
                new ServiceUnavailableError('mtn authentication is not configured'),
            )

            expect(requests).toStrictEqual([])
        })

        it('invalidates a cached access token and authenticates again on demand', async () => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)
            await client.getAccessToken(type)

            expect(client.invalidateAccessToken(type)).toBeUndefined()
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
            const accessToken = await client.getAccessToken(type)

            expect(typeof accessToken === 'string' && accessToken.length > 0).toBe(true)
            expect((await client.getAccessToken(type)) === accessToken).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type), givenMtnTokenUrl(type)])
        })

        it('does not fetch when invalidating before authentication', async () => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)

            expect(client.invalidateAccessToken(type)).toBeUndefined()
            expect(requests).toStrictEqual([])
            const accessToken = await client.getAccessToken(type)

            expect(typeof accessToken === 'string' && accessToken.length > 0).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
        })

        it('preserves the cached token when invalidating an unconfigured product', async () => {
            const otherType = type === 'collection' ? 'payout' : 'collection'
            const { client, requests } = givenMtnSandboxClient(fixture.params)
            const accessToken = await client.getAccessToken(type)

            expect(client.invalidateAccessToken(otherType)).toBeUndefined()
            expect((await client.getAccessToken(type)) === accessToken).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
        })

        it('creates a sandbox API user with an explicit fresh reference', async () => {
            const apiUserId = randomUUID()

            await expect(fixture.provisioner.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({
                apiUserId,
            })
        })

        it('creates a sandbox API user with a generated UUIDv4 reference', async () => {
            const result = await fixture.provisioner.createSandboxApiUser(type)

            expect(result).toStrictEqual({
                apiUserId: expect.stringMatching(
                    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
                ),
            })
        })

        it('rejects provisioning the same sandbox API user twice', async () => {
            await expectMtnError(
                fixture.provisioner.createSandboxApiUser(type, fixture.apiUserId),
                new ConflictError('MTN sandbox resource already exists'),
            )
        })

        it('creates an API key once for a fresh sandbox user and authenticates with it', async () => {
            const apiUserId = randomUUID()
            await expect(fixture.provisioner.createSandboxApiUser(type, apiUserId)).resolves.toStrictEqual({
                apiUserId,
            })

            const credential = await fixture.provisioner.createSandboxApiKey(type, apiUserId)
            const { client, requests } = givenMtnSandboxClient({
                ...fixture.params,
                [type]: { ...fixture.params[type]!, userId: apiUserId, credential },
            })
            const accessToken = await client.getAccessToken(type)

            expect(typeof credential === 'string' && credential.length > 0).toBe(true)
            expect(typeof accessToken === 'string' && accessToken.length > 0).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
        })

        it('rejects key creation for a fresh UUID that has not been provisioned', async () => {
            await expectMtnError(
                fixture.provisioner.createSandboxApiKey(type, randomUUID()),
                new ServiceUnavailableError('mtn sandbox provisioning failed'),
            )
        })

        describe.each(['createSandboxApiUser', 'createSandboxApiKey'] as const)('%s local safeguards', (operation) => {
            it.each(['', 'invalid'])('rejects invalid user reference %p without fetching', async (apiUserId) => {
                const { client, requests } = givenMtnSandboxClient(fixture.params)

                await expectMtnError(
                    client[operation](type, apiUserId),
                    new ValidationError({ apiUserId: ['Invalid UUID'] }),
                )

                expect(requests).toStrictEqual([])
            })

            it('rejects provisioning outside sandbox without fetching', async () => {
                const { client, requests } = givenMtnSandboxClient({ ...fixture.params, environment: 'production' })

                await expectMtnError(
                    client[operation](type, randomUUID()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )

                expect(requests).toStrictEqual([])
            })

            it('rejects an unconfigured product without borrowing its subscription', async () => {
                const otherType = type === 'collection' ? 'payout' : 'collection'
                const { client, requests } = givenMtnSandboxClient(fixture.params)

                await expectMtnError(
                    client[operation](otherType, randomUUID()),
                    new ServiceUnavailableError('mtn sandbox provisioning is not configured'),
                )

                expect(requests).toStrictEqual([])
            })
        })

        it('rejects an invalid callback host before creating a sandbox user', async () => {
            const { client, requests } = givenMtnSandboxClient({
                ...fixture.params,
                callbackHost: 'https://slide-sandbox.invalid/path',
            })

            await expectMtnError(
                client.createSandboxApiUser(type, randomUUID()),
                new ValidationError({ providerCallbackHost: ['Expected a hostname without a scheme, port, or path'] }),
            )

            expect(requests).toStrictEqual([])
        })

        it('submits a successful sandbox payment and confirms its final status', async () => {
            const input = givenMtnPayment()

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'SUCCESSFUL')

            expectMtnPayment(payment, input, type, 'SUCCESSFUL')
            expect(
                typeof payment.financialTransactionId === 'string' && payment.financialTransactionId.length > 0,
            ).toBe(true)
        })

        it('rejects a duplicate payment reference and preserves the original payment', async () => {
            const input = givenMtnPayment()
            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'SUCCESSFUL')
            expectMtnPayment(payment, input, type, 'SUCCESSFUL')

            await expectMtnError(
                fixture.client.submitPayment(type, { ...input, amount: '2', externalId: randomUUID() }),
                new ConflictError('MTN payment reference already exists'),
            )

            const unchangedPayment = await fixture.client.getPaymentStatus(type, input.referenceId)

            expectMtnPayment(unchangedPayment, input, type, 'SUCCESSFUL')
        })

        it('rejects payment submission with incorrect sandbox credentials', async () => {
            await expectMtnError(
                fixture.invalidClient.submitPayment(type, givenMtnPayment()),
                new ServiceUnavailableError('mtn authentication failed'),
            )
        })

        it.each<{ input: Partial<MtnPaymentInput>; errors: Record<string, string[]> }>([
            { input: { referenceId: 'invalid' }, errors: { referenceId: ['Invalid UUID'] } },
            { input: { amount: '0' }, errors: { amount: ['Invalid input'] } },
            {
                input: { amount: '1.234' },
                errors: { amount: ['Invalid string: must match pattern /^(0|[1-9]\\d*)(\\.\\d{1,2})?$/'] },
            },
            {
                input: { currency: 'eur' },
                errors: { currency: ['Invalid string: must match pattern /^[A-Z]{3}$/'] },
            },
            {
                input: { externalId: '' },
                errors: { externalId: ['Too small: expected string to have >=1 characters'] },
            },
            {
                input: { externalId: 'a'.repeat(101) },
                errors: { externalId: ['Too big: expected string to have <=100 characters'] },
            },
            {
                input: { phoneNumber: '+46733123470' },
                errors: { phoneNumber: ['Invalid string: must match pattern /^\\d{5,15}$/'] },
            },
        ])('rejects invalid payment input case %# without fetching', async ({ input, errors }) => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)

            await expectMtnError(client.submitPayment(type, givenMtnPayment(input)), new ValidationError(errors))

            expect(requests).toStrictEqual([])
        })

        it.each([
            { scenario: 'failed', phoneNumber: '46733123450' },
            { scenario: 'rejected', phoneNumber: '46733123451' },
            { scenario: 'expired', phoneNumber: '46733123452' },
            { scenario: type === 'collection' ? 'unknown payer' : 'insufficient funds', phoneNumber: '46733123455' },
        ])('confirms the documented $scenario outcome', async ({ phoneNumber }) => {
            const input = givenMtnPayment({ phoneNumber })

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'FAILED')

            expectMtnPayment(payment, input, type, 'FAILED')
            expect(payment.reason !== undefined).toBe(true)
        })

        it('keeps the documented ongoing account pending', async () => {
            const input = givenMtnPayment({ phoneNumber: '46733123453' })

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'PENDING')

            expectMtnPayment(payment, input, type, 'PENDING')
        })

        it('rejects status lookups for an unknown sandbox reference', async () => {
            await expectMtnError(fixture.client.getPaymentStatus(type, randomUUID()), new NotFoundError())
        })

        it('rejects status lookups with incorrect sandbox credentials', async () => {
            await expectMtnError(
                fixture.invalidClient.getPaymentStatus(type, randomUUID()),
                new ServiceUnavailableError('mtn authentication failed'),
            )
        })

        it.each(['', 'invalid'])('rejects invalid status reference %p without fetching', async (referenceId) => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)

            await expectMtnError(
                client.getPaymentStatus(type, referenceId),
                new ValidationError({ apiUserId: ['Invalid UUID'] }),
            )

            expect(requests).toStrictEqual([])
        })

        it.each(['', 'refund', 'COLLECTION'])(
            'rejects authentication for unsupported product %p without fetching',
            async (product) => {
                const { client, requests } = givenMtnSandboxClient(fixture.params)

                await expectMtnError(
                    client.getAccessToken(product as PaymentType),
                    new ServiceUnavailableError('mtn authentication is not configured'),
                )

                expect(requests).toStrictEqual([])
            },
        )

        it('preserves the cached token when invalidating an unsupported product', async () => {
            const { client, requests } = givenMtnSandboxClient(fixture.params)
            const accessToken = await client.getAccessToken(type)

            expect(client.invalidateAccessToken('refund' as PaymentType)).toBeUndefined()
            expect((await client.getAccessToken(type)) === accessToken).toBe(true)
            expect(requests).toStrictEqual([givenMtnTokenUrl(type)])
        })
    })
}
