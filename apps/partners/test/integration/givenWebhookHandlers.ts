import type {
    ApplicationContext,
    Operator,
    PaymentInput,
    PaymentProvider,
    PaymentRecord,
    PaymentType,
    ProviderNotification,
} from '@slide/core'
import { digestPaymentRequest } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartner, givenPartnerApplication } from './givenPartnerApp'

export function givenProviderCallbackPath(operator: Operator, type: PaymentType = 'collection') {
    if (operator === 'mtn') {
        return '/webhooks/mtn'
    }
    return `/webhooks/airtel/${type === 'collection' ? 'collections' : 'payouts'}`
}

export function expectHandlerResponse(
    response: Awaited<ReturnType<PartnerApp['request']>>,
    status: number,
    body: unknown,
) {
    expect({ status: response.status, body: response.body }).toStrictEqual({ status, body })
}

export async function givenHandlerApplication(fixture: PartnerApp) {
    const { partner, apiKey: partnerApiKey } = await givenPartner(fixture)
    const { application, apiKey } = await givenPartnerApplication(fixture, partnerApiKey)
    const context: ApplicationContext = { partnerId: partner.id, applicationId: application.id }
    return { partner, application, partnerApiKey, apiKey, context, headers: { 'x-api-key': apiKey } }
}

export async function givenHandlerRecords(fixture: PartnerApp) {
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

export async function givenWebhookApplication(fixture: PartnerApp) {
    const account = await givenHandlerApplication(fixture)
    const response = await fixture.request(
        'PATCH',
        '/partner/config',
        {
            collectionWebhookUrl: 'https://example.test/collections',
            payoutWebhookUrl: 'https://example.test/payouts',
            webhookSecret: 's'.repeat(32),
        },
        account.headers,
    )
    expectHandlerResponse(response, 200, {
        message: 'Ok',
        data: {
            config: {
                ...account.application,
                collectionWebhookUrl: 'https://example.test/collections',
                payoutWebhookUrl: 'https://example.test/payouts',
                webhookSecretConfigured: true,
                collateral: 0,
                reservedCollateral: 0,
                collectionFee: 0,
                payoutFee: 0,
                currency: 'ZMW',
            },
        },
    })
    return account
}

export function givenWebhookNotification(
    payment: PaymentRecord,
    changes: Partial<ProviderNotification> = {},
): ProviderNotification {
    return {
        paymentId: payment.id,
        operator: payment.operator,
        reference: `provider-${payment.id}`,
        amount: payment.amount,
        currency: payment.currency,
        status: 'successful',
        ...changes,
    }
}

export async function givenWebhookPayment(
    fixture: PartnerApp,
    context: ApplicationContext,
    operator: Operator,
    type: PaymentType = 'collection',
) {
    const input: PaymentInput = {
        amount: 1250,
        currency: 'ZMW',
        reference: 'callback-invoice',
        phoneNumber: operator === 'mtn' ? '+260961234567' : '+260971234567',
        operator,
    }
    if (type === 'payout') {
        const funding = { ...input, amount: 5000, reference: 'callback-funding' }
        const collection = await fixture.payments.create(
            context,
            'collection',
            funding,
            randomUUID(),
            digestPaymentRequest('collection', funding),
            false,
        )
        await fixture.payments.applyProviderNotification(givenWebhookNotification(collection))
    }
    return fixture.payments.create(context, type, input, randomUUID(), digestPaymentRequest(type, input), false)
}

export function givenWebhookProvider(fixture: PartnerApp) {
    const provider = {
        sandbox: false,
        collect: jest.fn<ReturnType<PaymentProvider['collect']>, Parameters<PaymentProvider['collect']>>(),
        payout: jest.fn<ReturnType<PaymentProvider['payout']>, Parameters<PaymentProvider['payout']>>(),
        getStatus: jest.fn<ReturnType<PaymentProvider['getStatus']>, Parameters<PaymentProvider['getStatus']>>(),
        parseNotification: jest.fn<
            ReturnType<PaymentProvider['parseNotification']>,
            Parameters<PaymentProvider['parseNotification']>
        >(),
    } satisfies PaymentProvider
    const get = jest.fn<PaymentProvider, [Operator, PaymentType?]>()
    fixture.providers.get = get
    return { provider, get }
}

export function expectWebhookProviderCalls(
    provider: ReturnType<typeof givenWebhookProvider>['provider'],
    bodies: unknown[] = [],
) {
    expect(provider.collect.mock.calls).toStrictEqual([])
    expect(provider.payout.mock.calls).toStrictEqual([])
    expect(provider.getStatus.mock.calls).toStrictEqual([])
    expect(
        provider.parseNotification.mock.calls.map(([body, headers]) => ({
            body: Buffer.from(body).toString('utf8'),
            contentType: headers['content-type'],
            fixtureToken: headers['x-fixture-token'],
        })),
    ).toStrictEqual(
        bodies.map((body) => ({
            body: JSON.stringify(body),
            contentType: 'application/json',
            fixtureToken: 'controlled-parser-fixture',
        })),
    )
}

export async function expectWebhookTransition(
    fixture: PartnerApp,
    before: Awaited<ReturnType<typeof givenHandlerRecords>>,
    payment: PaymentRecord,
    notification: ProviderNotification,
    collateral: bigint,
    reservedCollateral: bigint,
) {
    const after = await givenHandlerRecords(fixture)
    const terminal = notification.status === 'successful' || notification.status === 'failed'
    const storedApplication = before.applications.find((application) => application.id === payment.applicationId)!
    const storedPayment = before.payments.find((stored) => stored.id === payment.id)!
    const updatedPayment = {
        ...storedPayment,
        status: notification.status,
        providerReference: notification.reference,
        collateralReserved: payment.type === 'payout' && !terminal,
        collateralApplied: notification.status === 'successful',
        feeApplied: notification.status === 'successful',
        updatedAt: expect.any(Date),
    }
    expect(after.applications).toStrictEqual(
        before.applications.map((application) =>
            application.id === payment.applicationId ? { ...application, collateral, reservedCollateral } : application,
        ),
    )
    expect(after.payments).toStrictEqual(
        before.payments.map((stored) => (stored.id === payment.id ? updatedPayment : stored)),
    )
    expect(after.partners).toStrictEqual(before.partners)
    expect(after.apiKeys).toStrictEqual(before.apiKeys)
    expect(after.transactions).toStrictEqual(before.transactions)
    expect(after.jobs.filter((job) => job.paymentId !== payment.id)).toStrictEqual(
        before.jobs.filter((job) => job.paymentId !== payment.id),
    )
    const expectedJobs = before.jobs.filter((job) => job.paymentId === payment.id)
    if (terminal) {
        const updated = after.payments.find((stored) => stored.id === payment.id)!
        expect(
            after.jobs
                .filter((job) => job.paymentId === payment.id)
                .sort((left, right) => left.type.localeCompare(right.type)),
        ).toStrictEqual([
            {
                id: expect.any(String),
                paymentId: payment.id,
                type: 'deliverWebhook',
                status: 'queued',
                attempts: 0,
                availableAt: expect.any(Date),
                lockedAt: null,
                leaseToken: null,
                destination: `https://example.test/${payment.type}s`,
                secretEncrypted: storedApplication.webhookSecretEncrypted,
                payload: {
                    type: `${payment.type}.${notification.status}`,
                    payment: {
                        ...payment,
                        amount: payment.amount / 100,
                        feeAmount: payment.feeAmount / 100,
                        feeApplied: notification.status === 'successful',
                        status: notification.status,
                        providerReference: notification.reference,
                        createdAt: payment.createdAt.toISOString(),
                        updatedAt: updated.updatedAt.toISOString(),
                    },
                },
                lastError: null,
                createdAt: expect.any(Date),
            },
            ...expectedJobs,
        ])
    } else {
        expect(after.jobs.filter((job) => job.paymentId === payment.id)).toStrictEqual(expectedJobs)
    }
    expect(after.audits.filter((audit) => audit.paymentId !== payment.id)).toStrictEqual(
        before.audits.filter((audit) => audit.paymentId !== payment.id),
    )
    expect(
        after.audits
            .filter((audit) => audit.paymentId === payment.id)
            .sort((left, right) => left.action.localeCompare(right.action)),
    ).toStrictEqual(
        [
            ...before.audits.filter((audit) => audit.paymentId === payment.id),
            {
                id: expect.any(String),
                applicationId: payment.applicationId,
                paymentId: payment.id,
                action: `${payment.type}.${notification.status}`,
                requestId: null,
                createdAt: expect.any(Date),
            },
        ].sort((left, right) => left.action.localeCompare(right.action)),
    )
}
