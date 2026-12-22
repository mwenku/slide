import type { Transaction } from '@prisma/client'
import type { ApplicationContext, PaymentInput, PaymentProvider, PaymentRecord, PaymentType } from '@slide/core'
import { digestPaymentRequest } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartner, givenPartnerApplication } from './givenPartnerApp'

const paymentIdentifierPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const paymentTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

export function givenPaymentHandlerInput(changes: Partial<PaymentInput> = {}): PaymentInput {
    return {
        amount: 1250,
        currency: 'ZMW',
        reference: 'invoice-123',
        phoneNumber: '+260971234567',
        operator: 'mtn',
        ...changes,
    }
}

export function givenPaymentHandlerProvider(fixture: PartnerApp) {
    async function unexpectedCall(): Promise<never> {
        throw new Error('Unexpected payment provider call')
    }

    const provider = {
        sandbox: true,
        collect: jest.fn(unexpectedCall),
        payout: jest.fn(unexpectedCall),
        getStatus: jest.fn(unexpectedCall),
        parseNotification: jest.fn(unexpectedCall),
    } satisfies PaymentProvider
    const selectProvider = jest.fn().mockReturnValueOnce(provider)
    fixture.providers.get = selectProvider
    return { provider, selectProvider }
}

export function expectPaymentHandlerProviderUnused(
    provider: ReturnType<typeof givenPaymentHandlerProvider>['provider'],
) {
    expect(provider.collect.mock.calls).toStrictEqual([])
    expect(provider.payout.mock.calls).toStrictEqual([])
    expect(provider.getStatus.mock.calls).toStrictEqual([])
    expect(provider.parseNotification.mock.calls).toStrictEqual([])
}

export async function givenPaymentHandlerSeed(
    fixture: PartnerApp,
    context: ApplicationContext,
    type: PaymentType = 'collection',
    input = givenPaymentHandlerInput(),
) {
    return fixture.payments.create(context, type, input, randomUUID(), digestPaymentRequest(type, input), true)
}

export async function givenPaymentHandlerApplication(fixture: PartnerApp, collateral = 0) {
    const { partner, apiKey: partnerApiKey } = await givenPartner(fixture)
    const { application, apiKey } = await givenPartnerApplication(fixture, partnerApiKey)
    const context: ApplicationContext = { partnerId: partner.id, applicationId: application.id }
    if (collateral > 0) {
        const funding = await givenPartnerApplication(fixture, partnerApiKey, 'Funding')
        const payment = await givenPaymentHandlerSeed(
            fixture,
            { ...context, applicationId: funding.application.id },
            'collection',
            givenPaymentHandlerInput({ amount: collateral, reference: 'collateral-funding' }),
        )
        await fixture.payments.applyProviderNotification({
            paymentId: payment.id,
            operator: payment.operator,
            reference: `funding-${payment.id}`,
            amount: payment.amount,
            currency: payment.currency,
            status: 'successful',
        })
    }
    return {
        partner,
        application,
        context,
        headers: { 'x-api-key': apiKey },
        partnerHeaders: { 'x-api-key': partnerApiKey },
    }
}

export async function givenPaymentHandlerAuthentication(
    fixture: PartnerApp,
    condition: string,
): Promise<Record<string, string>> {
    const account = await givenPaymentHandlerApplication(fixture)
    if (condition === 'missing') {
        return {}
    }
    if (condition === 'malformed') {
        return { 'x-api-key': 'invalid' }
    }
    if (condition === 'unknown') {
        return { 'x-api-key': `slide_sk_${'f'.repeat(64)}` }
    }
    if (condition === 'management') {
        return account.partnerHeaders
    }
    if (condition === 'revoked') {
        expectPaymentHandlerResponse(
            await fixture.request(
                'DELETE',
                `/apps/${account.context.applicationId}/key`,
                undefined,
                account.partnerHeaders,
            ),
            200,
            { message: 'Ok', data: {} },
        )
        return account.headers
    }
    if (condition === 'inactive application') {
        expectPaymentHandlerResponse(
            await fixture.request(
                'PATCH',
                `/apps/${account.context.applicationId}`,
                { active: false },
                account.partnerHeaders,
            ),
            200,
            { message: 'Ok', data: { application: { ...account.application, active: false } } },
        )
        return account.headers
    }
    if (condition === 'inactive partner') {
        expectPaymentHandlerResponse(
            await fixture.request(
                'PATCH',
                `/admin/partners/${account.context.partnerId}`,
                { active: false },
                fixture.adminHeaders,
            ),
            200,
            { message: 'Ok', data: { partner: { ...account.partner, active: false } } },
        )
        return account.headers
    }
    throw new Error(`Unexpected authentication condition: ${condition}`)
}

export async function givenPaymentHandlerState(fixture: PartnerApp) {
    const [partners, applications, apiKeys, payments, transactions, jobs, audits] = await Promise.all([
        fixture.database.partner.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.application.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.apiKey.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.payment.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.transaction.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.outboxJob.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.auditLog.findMany({ orderBy: { id: 'asc' } }),
    ])
    return { partners, applications, apiKeys, payments, transactions, jobs, audits }
}

export function expectPaymentHandlerResponse(
    response: Awaited<ReturnType<PartnerApp['request']>>,
    status: number,
    body: unknown,
) {
    expect({ status: response.status, body: response.body }).toStrictEqual({ status, body })
}

export function givenPaymentHandlerResponse(payment: PaymentRecord) {
    return { ...payment, createdAt: payment.createdAt.toISOString(), updatedAt: payment.updatedAt.toISOString() }
}

export function givenTransactionHandlerResponse(transaction: Transaction) {
    return { ...transaction, amount: Number(transaction.amount), createdAt: transaction.createdAt.toISOString() }
}

export function givenPaymentHandlerCursor(record: { id: string; createdAt: string }) {
    return Buffer.from(JSON.stringify({ id: record.id, createdAt: record.createdAt })).toString('base64url')
}

export async function givenPaymentHandlerPage(
    fixture: PartnerApp,
    resource: 'collections' | 'payouts' | 'transactions',
) {
    const account = await givenPaymentHandlerApplication(fixture, 5000)
    const type = resource === 'payouts' ? 'payout' : 'collection'
    const payments = []
    const amounts = resource === 'transactions' ? [100, 200, 300] : [100, 200, 300, 400]
    for (const amount of amounts) {
        const payment = await givenPaymentHandlerSeed(
            fixture,
            account.context,
            type,
            givenPaymentHandlerInput({ amount, reference: `invoice-${amount}` }),
        )
        const createdAt = new Date(`2026-12-${amount === 100 ? '20' : amount === 400 ? '22' : '21'}T00:00:00.000Z`)
        const storedPayment = await fixture.database.payment.update({ where: { id: payment.id }, data: { createdAt } })
        payments.push({ ...payment, createdAt: storedPayment.createdAt, updatedAt: storedPayment.updatedAt })
    }
    const otherPayment = await givenPaymentHandlerSeed(
        fixture,
        account.context,
        type === 'collection' ? 'payout' : 'collection',
    )
    if (resource === 'transactions') {
        payments.push(otherPayment)
    }
    const records =
        resource === 'transactions'
            ? await Promise.all(
                  payments.map(async (payment) =>
                      givenTransactionHandlerResponse(
                          await fixture.database.transaction.findUniqueOrThrow({ where: { paymentId: payment.id } }),
                      ),
                  ),
              )
            : payments.map(givenPaymentHandlerResponse)
    records.sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
    return { headers: account.headers, records }
}

function comparePaymentIdentifiers(left: { id: string }, right: { id: string }) {
    return left.id.localeCompare(right.id)
}

export async function expectPaymentHandlerCreation(
    fixture: PartnerApp,
    response: Awaited<ReturnType<PartnerApp['request']>>,
    context: ApplicationContext,
    type: PaymentType,
    input: PaymentInput,
    idempotencyKey: string,
    previousState: Awaited<ReturnType<typeof givenPaymentHandlerState>>,
) {
    expectPaymentHandlerResponse(response, 200, {
        message: 'Ok',
        data: {
            [type]: {
                ...context,
                ...input,
                id: expect.stringMatching(paymentIdentifierPattern),
                type,
                status: 'created',
                providerReference: null,
                sandbox: true,
                createdAt: expect.stringMatching(paymentTimestampPattern),
                updatedAt: expect.stringMatching(paymentTimestampPattern),
            },
        },
    })
    const payment = response.body.data[type]
    const [storedPayment, transactions, jobs, audits] = await Promise.all([
        fixture.database.payment.findUniqueOrThrow({ where: { id: payment.id } }),
        fixture.database.transaction.findMany({ where: { paymentId: payment.id } }),
        fixture.database.outboxJob.findMany({ where: { paymentId: payment.id } }),
        fixture.database.auditLog.findMany({ where: { paymentId: payment.id } }),
    ])
    expect(storedPayment).toStrictEqual({
        ...payment,
        amount: BigInt(input.amount),
        createdAt: new Date(payment.createdAt),
        updatedAt: new Date(payment.updatedAt),
        idempotencyKey,
        requestDigest: digestPaymentRequest(type, input),
        submissionAttempted: false,
        collateralReserved: type === 'payout',
        collateralApplied: false,
    })
    expect(transactions).toStrictEqual([
        {
            ...context,
            id: expect.stringMatching(paymentIdentifierPattern),
            paymentId: payment.id,
            type,
            amount: BigInt(input.amount),
            currency: input.currency,
            reference: input.reference,
            operator: input.operator,
            createdAt: expect.any(Date),
        },
    ])
    expect(jobs).toStrictEqual([
        {
            id: expect.stringMatching(paymentIdentifierPattern),
            paymentId: payment.id,
            type: 'submitPayment',
            status: 'queued',
            attempts: 0,
            availableAt: expect.any(Date),
            lockedAt: null,
            leaseToken: null,
            destination: null,
            secretEncrypted: null,
            payload: null,
            lastError: null,
            createdAt: expect.any(Date),
        },
    ])
    expect(audits).toStrictEqual([
        {
            id: expect.stringMatching(paymentIdentifierPattern),
            applicationId: context.applicationId,
            paymentId: payment.id,
            action: `${type}.created`,
            requestId: null,
            createdAt: expect.any(Date),
        },
    ])
    const state = await givenPaymentHandlerState(fixture)
    const reservation = type === 'payout' ? BigInt(input.amount) : 0n
    expect(state).toStrictEqual({
        ...previousState,
        partners: previousState.partners.map((partner) =>
            partner.id === context.partnerId
                ? {
                      ...partner,
                      collateral: partner.collateral - reservation,
                      reservedCollateral: partner.reservedCollateral + reservation,
                  }
                : partner,
        ),
        payments: [...previousState.payments, storedPayment].sort(comparePaymentIdentifiers),
        transactions: [...previousState.transactions, ...transactions].sort(comparePaymentIdentifiers),
        jobs: [...previousState.jobs, ...jobs].sort(comparePaymentIdentifiers),
        audits: [...previousState.audits, ...audits].sort(comparePaymentIdentifiers),
    })
    return state
}
