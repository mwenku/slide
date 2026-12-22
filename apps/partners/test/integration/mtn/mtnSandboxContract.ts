import { ConflictError, NotFoundError, ServiceUnavailableError } from '@slide/core'
import type { PaymentType } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { MtnPaymentInput, MtnPaymentStatus } from '../../../src/clients/mtnClient'
import { givenMtnPayment, givenMtnSandbox, waitForMtnPayment } from './givenMtnSandbox'

function expectMtnPayment(payment: MtnPaymentStatus, input: MtnPaymentInput, type: PaymentType, status: MtnPaymentStatus['status']) {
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
            const accessToken = await fixture.client.getAccessToken(type)

            expect(typeof accessToken === 'string' && accessToken.length > 0).toBe(true)
            expect(await fixture.client.getAccessToken(type) === accessToken).toBe(true)
        })

        it('rejects incorrect sandbox credentials with a sanitized error', async () => {
            const error = await fixture.invalidClient.getAccessToken(type).then(() => undefined, error => error)
            if (!(error instanceof ServiceUnavailableError)) {
                throw new Error('Expected MTN sandbox to reject incorrect credentials')
            }
            expect({ statusCode: error.statusCode, message: error.message }).toStrictEqual({
                statusCode: 503, message: 'mtn authentication failed',
            })
        })

        it('rejects provisioning the same sandbox API user twice', async () => {
            await expect(fixture.provisioner.createSandboxApiUser(type, fixture.apiUserId)).rejects.toStrictEqual(new ConflictError('MTN sandbox resource already exists'))
        })

        it('submits a successful sandbox payment and confirms its final status', async () => {
            const input = givenMtnPayment()

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'SUCCESSFUL')

            expectMtnPayment(payment, input, type, 'SUCCESSFUL')
            expect(typeof payment.financialTransactionId === 'string' && payment.financialTransactionId.length > 0).toBe(true)
        })

        it.each([
            { scenario: 'failed', phoneNumber: '46733123450' },
            { scenario: 'rejected', phoneNumber: '46733123451' },
            { scenario: 'expired', phoneNumber: '46733123452' },
            { scenario: type === 'collection' ? 'unknown payer' : 'insufficient funds', phoneNumber: '46733123455' },
        ])('confirms the documented $scenario outcome', async ({ phoneNumber }) => {
            const input = givenMtnPayment(phoneNumber)

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'FAILED')

            expectMtnPayment(payment, input, type, 'FAILED')
            expect(payment.reason !== undefined).toBe(true)
        })

        it('keeps the documented ongoing account pending', async () => {
            const input = givenMtnPayment('46733123453')

            await expect(fixture.client.submitPayment(type, input)).resolves.toBeUndefined()
            const payment = await waitForMtnPayment(fixture.client, type, input.referenceId, 'PENDING')

            expectMtnPayment(payment, input, type, 'PENDING')
        })

        it('rejects status lookups for an unknown sandbox reference', async () => {
            await expect(fixture.client.getPaymentStatus(type, randomUUID())).rejects.toStrictEqual(new NotFoundError())
        })
    })
}
