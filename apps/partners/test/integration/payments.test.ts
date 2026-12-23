import { Prisma } from '@prisma/client'
import type { ApplicationContext, PaymentInput, PaymentRecord, PaymentType, ProviderNotification } from '@slide/core'
import { ApplicationError, ConflictError, digestPaymentRequest } from '@slide/core'
import { randomUUID } from 'node:crypto'
import type { PartnerApp } from './givenPartnerApp'
import { givenPartner, givenPartnerApp, givenPartnerApplication } from './givenPartnerApp'
import { givenProviderCallbackPath } from './givenWebhookHandlers'

let fixture: PartnerApp

function givenPaymentInput(changes: Partial<PaymentInput> = {}): PaymentInput {
    return {
        amount: 1250,
        currency: 'ZMW',
        reference: 'invoice-123',
        phoneNumber: '+260971234567',
        operator: 'mtn',
        ...changes,
    }
}

async function givenPaymentApplication() {
    const { partner, apiKey: partnerApiKey } = await givenPartner(fixture)
    const { application, apiKey } = await givenPartnerApplication(fixture, partnerApiKey)
    const context: ApplicationContext = { partnerId: partner.id, applicationId: application.id }
    return {
        partnerApiKey,
        context,
        headers: { 'x-api-key': apiKey },
    }
}

async function givenPayment(
    context: ApplicationContext,
    type: PaymentType = 'collection',
    input = givenPaymentInput(),
    idempotencyKey = randomUUID(),
) {
    const payment = await fixture.payments.create(
        context,
        type,
        input,
        idempotencyKey,
        digestPaymentRequest(type, input),
        false,
    )
    expect(payment).toStrictEqual({
        ...context,
        ...input,
        id: expect.any(String),
        type,
        status: 'created',
        feeAmount: 0,
        feeApplied: false,
        providerReference: null,
        sandbox: false,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
    })
    return payment
}

function givenNotification(payment: PaymentRecord, changes: Partial<ProviderNotification> = {}): ProviderNotification {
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

async function givenFundedPaymentApplication(amount = 5000) {
    const account = await givenPaymentApplication()
    const collection = await givenPayment(
        account.context,
        'collection',
        givenPaymentInput({ amount, reference: 'collateral-funding' }),
    )
    await fixture.payments.applyProviderNotification(givenNotification(collection))
    await expectCollateral(account.context, BigInt(amount), 0n)
    return account
}

async function getPaymentState() {
    const [partners, applications, payments, transactions, jobs, audits] = await Promise.all([
        fixture.database.partner.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.application.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.payment.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.transaction.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.outboxJob.findMany({ orderBy: { id: 'asc' } }),
        fixture.database.auditLog.findMany({ orderBy: { id: 'asc' } }),
    ])
    return { partners, applications, payments, transactions, jobs, audits }
}

async function expectCollateral(context: ApplicationContext, collateral: bigint, reservedCollateral: bigint) {
    await expect(
        fixture.database.application.findUniqueOrThrow({
            where: { id: context.applicationId, partnerId: context.partnerId },
            select: { collateral: true, reservedCollateral: true },
        }),
    ).resolves.toStrictEqual({ collateral, reservedCollateral })
}

async function expectPaymentFlags(payment: PaymentRecord, collateralReserved: boolean, collateralApplied: boolean) {
    await expect(
        fixture.database.payment.findUniqueOrThrow({
            where: { id: payment.id },
            select: { status: true, collateralReserved: true, collateralApplied: true, feeApplied: true },
        }),
    ).resolves.toStrictEqual({
        status: payment.status,
        collateralReserved,
        collateralApplied,
        feeApplied: collateralApplied,
    })
}

async function expectPaymentActivity(payment: PaymentRecord, actions: string[]) {
    const [transactions, jobs, audits] = await Promise.all([
        fixture.database.transaction.findMany({ where: { paymentId: payment.id } }),
        fixture.database.outboxJob.findMany({ where: { paymentId: payment.id } }),
        fixture.database.auditLog.findMany({ where: { paymentId: payment.id }, orderBy: { action: 'asc' } }),
    ])
    expect(transactions).toStrictEqual([
        {
            id: expect.any(String),
            paymentId: payment.id,
            partnerId: payment.partnerId,
            applicationId: payment.applicationId,
            type: payment.type,
            amount: BigInt(payment.amount),
            feeAmount: BigInt(payment.feeAmount),
            currency: payment.currency,
            reference: payment.reference,
            operator: payment.operator,
            createdAt: expect.any(Date),
        },
    ])
    expect(jobs).toStrictEqual([
        {
            id: expect.any(String),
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
    expect(audits).toStrictEqual(
        [...actions].sort().map((action) => ({
            id: expect.any(String),
            applicationId: payment.applicationId,
            paymentId: payment.id,
            action,
            requestId: null,
            createdAt: expect.any(Date),
        })),
    )
}

function paymentResponse(payment: PaymentRecord) {
    return {
        ...payment,
        amount: payment.amount / 100,
        feeAmount: payment.feeAmount / 100,
        createdAt: payment.createdAt.toISOString(),
        updatedAt: payment.updatedAt.toISOString(),
    }
}

async function expectHttp(response: ReturnType<PartnerApp['request']>, status: number, body: unknown) {
    const received = await response
    expect({ status: received.status, body: received.body }).toStrictEqual({ status, body })
}

async function expectPaymentError(operation: Promise<unknown>, expected: ApplicationError) {
    const error = await operation.catch((error: unknown) => error)
    expect(error).toBeInstanceOf(expected.constructor)
    if (!(error instanceof ApplicationError)) {
        throw error
    }
    expect({ statusCode: error.statusCode, message: error.message }).toStrictEqual({
        statusCode: expected.statusCode,
        message: expected.message,
    })
}

async function expectImmutableTransaction(operation: Promise<unknown>) {
    try {
        await operation
    } catch (error) {
        expect(error).toBeInstanceOf(Prisma.PrismaClientKnownRequestError)
        if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
            throw error
        }
        expect({ code: error.code, metadata: error.meta }).toStrictEqual({
            code: 'P2010',
            metadata: { code: 'P0001', message: 'ERROR: Transaction records are immutable' },
        })
        return
    }
    throw new Error('Expected transaction mutation to be rejected')
}

describe('payments with PostgreSQL', () => {
    beforeAll(async () => {
        fixture = await givenPartnerApp()
    })

    beforeEach(async () => {
        await fixture.reset()
    })

    afterAll(async () => {
        await fixture?.close()
    })

    it('credits a verified collection once and ignores repeated or contradictory terminal notifications', async () => {
        const { context } = await givenPaymentApplication()
        const payment = await givenPayment(context)
        await expectCollateral(context, 0n, 0n)

        const notification = givenNotification(payment)
        const settled = await fixture.payments.applyProviderNotification(notification)
        expect(settled).toStrictEqual({
            ...payment,
            status: 'successful',
            feeApplied: true,
            providerReference: notification.reference,
            updatedAt: expect.any(Date),
        })
        await expectCollateral(context, 1250n, 0n)
        await expectPaymentFlags(settled, false, true)
        await expectPaymentActivity(payment, ['collection.created', 'collection.successful'])

        const state = await getPaymentState()
        await expect(fixture.payments.applyProviderNotification(notification)).resolves.toStrictEqual(settled)
        await expect(
            fixture.payments.applyProviderNotification({ ...notification, status: 'failed' }),
        ).resolves.toStrictEqual(settled)
        await expect(getPaymentState()).resolves.toStrictEqual(state)
    })

    it('does not credit a failed collection or accept a later contradictory success', async () => {
        const { context } = await givenPaymentApplication()
        const payment = await givenPayment(context)
        const notification = givenNotification(payment, { status: 'failed' })

        const settled = await fixture.payments.applyProviderNotification(notification)
        expect(settled).toStrictEqual({
            ...payment,
            status: 'failed',
            providerReference: notification.reference,
            updatedAt: expect.any(Date),
        })
        await expectCollateral(context, 0n, 0n)
        await expectPaymentActivity(payment, ['collection.created', 'collection.failed'])
        await expectPaymentFlags(settled, false, false)
        const state = await getPaymentState()

        await expect(fixture.payments.applyProviderNotification(notification)).resolves.toStrictEqual(settled)
        await expect(
            fixture.payments.applyProviderNotification({ ...notification, status: 'successful' }),
        ).resolves.toStrictEqual(settled)
        await expect(getPaymentState()).resolves.toStrictEqual(state)
    })

    it('reserves a payout with one immutable transaction, submission job and creation audit', async () => {
        const { context } = await givenFundedPaymentApplication()

        const payment = await givenPayment(context, 'payout')

        await expectCollateral(context, 3750n, 1250n)
        await expectPaymentFlags(payment, true, false)
        await expectPaymentActivity(payment, ['payout.created'])
    })

    it('consumes a successful payout reservation once without restoring collateral', async () => {
        const { context } = await givenFundedPaymentApplication()
        const payment = await givenPayment(context, 'payout')
        const notification = givenNotification(payment)

        const settled = await fixture.payments.applyProviderNotification(notification)
        expect(settled).toStrictEqual({
            ...payment,
            status: 'successful',
            feeApplied: true,
            providerReference: notification.reference,
            updatedAt: expect.any(Date),
        })
        await expectCollateral(context, 3750n, 0n)
        await expectPaymentFlags(settled, false, true)
        await expectPaymentActivity(payment, ['payout.created', 'payout.successful'])
        const state = await getPaymentState()

        await expect(fixture.payments.applyProviderNotification(notification)).resolves.toStrictEqual(settled)
        await expect(
            fixture.payments.applyProviderNotification({ ...notification, status: 'failed' }),
        ).resolves.toStrictEqual(settled)
        await expect(getPaymentState()).resolves.toStrictEqual(state)
    })

    it('releases a confirmed failed payout reservation once', async () => {
        const { context } = await givenFundedPaymentApplication()
        const payment = await givenPayment(context, 'payout')
        const notification = givenNotification(payment, { status: 'failed' })

        const settled = await fixture.payments.applyProviderNotification(notification)
        expect(settled).toStrictEqual({
            ...payment,
            status: 'failed',
            providerReference: notification.reference,
            updatedAt: expect.any(Date),
        })
        await expectCollateral(context, 5000n, 0n)
        await expectPaymentFlags(settled, false, false)
        await expectPaymentActivity(payment, ['payout.created', 'payout.failed'])
        const state = await getPaymentState()

        await expect(fixture.payments.applyProviderNotification(notification)).resolves.toStrictEqual(settled)
        await expect(
            fixture.payments.applyProviderNotification({ ...notification, status: 'successful' }),
        ).resolves.toStrictEqual(settled)
        await expect(getPaymentState()).resolves.toStrictEqual(state)
    })

    it.each(['pending', 'unknown'] as const)(
        'retains the payout reservation when its outcome is %s',
        async (status) => {
            const { context } = await givenFundedPaymentApplication()
            const payment = await givenPayment(context, 'payout')
            const notification = givenNotification(payment, { status })

            await expect(fixture.payments.applyProviderNotification(notification)).resolves.toStrictEqual({
                ...payment,
                status,
                providerReference: notification.reference,
                updatedAt: expect.any(Date),
            })

            await expectCollateral(context, 3750n, 1250n)
            await expectPaymentFlags({ ...payment, status }, true, false)
            await expectPaymentActivity(payment, ['payout.created', `payout.${status}`])
        },
    )

    it('rolls back an insufficient payout without a payment, transaction, job, audit or reservation', async () => {
        const { context } = await givenFundedPaymentApplication(1249)
        const input = givenPaymentInput()
        const state = await getPaymentState()

        await expectPaymentError(
            fixture.payments.create(
                context,
                'payout',
                input,
                randomUUID(),
                digestPaymentRequest('payout', input),
                false,
            ),
            new ApplicationError(409, 'Insufficient collateral'),
        )

        await expect(getPaymentState()).resolves.toStrictEqual(state)
        await expectCollateral(context, 1249n, 0n)
    })

    it('reuses an identical idempotency key without another reservation, transaction, job or audit', async () => {
        const { context, headers } = await givenFundedPaymentApplication()
        const input = givenPaymentInput()
        const idempotencyKey = randomUUID()
        const payment = await givenPayment(context, 'payout', input, idempotencyKey)
        const state = await getPaymentState()

        await expect(
            fixture.payments.create(
                context,
                'payout',
                input,
                idempotencyKey,
                digestPaymentRequest('payout', input),
                false,
            ),
        ).resolves.toStrictEqual(payment)
        await expectHttp(
            fixture.request(
                'POST',
                '/payouts',
                { ...input, amount: input.amount / 100 },
                { ...headers, 'idempotency-key': idempotencyKey },
            ),
            200,
            { message: 'Ok', data: { payout: paymentResponse(payment) } },
        )

        await expect(getPaymentState()).resolves.toStrictEqual(state)
        await expectCollateral(context, 3750n, 1250n)
    })

    it('rejects changed instructions for an idempotency key and rolls back the attempted reservation', async () => {
        const { context, headers } = await givenFundedPaymentApplication()
        const idempotencyKey = randomUUID()
        await givenPayment(context, 'payout', givenPaymentInput(), idempotencyKey)
        const input = givenPaymentInput({ reference: 'changed-invoice' })
        const state = await getPaymentState()

        await expectPaymentError(
            fixture.payments.create(
                context,
                'payout',
                input,
                idempotencyKey,
                digestPaymentRequest('payout', input),
                false,
            ),
            new ConflictError('Idempotency key is already used for different payment instructions'),
        )
        await expectHttp(
            fixture.request(
                'POST',
                '/payouts',
                { ...input, amount: input.amount / 100 },
                { ...headers, 'idempotency-key': idempotencyKey },
            ),
            409,
            { message: 'Idempotency key is already used for different payment instructions' },
        )

        await expect(getPaymentState()).resolves.toStrictEqual(state)
        await expectCollateral(context, 3750n, 1250n)
    })

    it.each<Partial<ProviderNotification>>([
        { amount: 1251 },
        { operator: 'airtel' },
        { currency: 'USD' },
        { reference: 'different-provider-reference' },
    ])('rolls back a mismatched provider notification %j', async (changes) => {
        const { context } = await givenFundedPaymentApplication()
        const payment = await givenPayment(context, 'payout')
        const notification = givenNotification(payment)
        await fixture.payments.applyProviderNotification({ ...notification, status: 'pending' })
        const state = await getPaymentState()

        await expectPaymentError(
            fixture.payments.applyProviderNotification({ ...notification, ...changes }),
            new ConflictError('Provider notification does not match payment'),
        )

        await expect(getPaymentState()).resolves.toStrictEqual(state)
        await expectCollateral(context, 3750n, 1250n)
    })

    it.each(['update', 'delete'] as const)(
        'rejects transaction %s through the PostgreSQL immutability trigger',
        async (mutation) => {
            const { context } = await givenPaymentApplication()
            const payment = await givenPayment(context)
            const transaction = await fixture.database.transaction.findUniqueOrThrow({
                where: { paymentId: payment.id },
            })
            const state = await getPaymentState()
            const operation =
                mutation === 'update'
                    ? fixture.database
                          .$executeRaw`UPDATE "Transaction" SET "reference" = 'changed-invoice' WHERE "id" = ${transaction.id}::uuid`
                    : fixture.database.$executeRaw`DELETE FROM "Transaction" WHERE "id" = ${transaction.id}::uuid`

            await expectImmutableTransaction(operation)

            await expect(
                fixture.database.transaction.findUniqueOrThrow({ where: { id: transaction.id } }),
            ).resolves.toStrictEqual(transaction)
            await expect(getPaymentState()).resolves.toStrictEqual(state)
        },
    )

    it('commits only one of two competing payouts against collateral sufficient for one', async () => {
        const { context } = await givenFundedPaymentApplication(1250)
        const input = givenPaymentInput()
        const results = await Promise.allSettled([
            fixture.payments.create(
                context,
                'payout',
                input,
                randomUUID(),
                digestPaymentRequest('payout', input),
                false,
            ),
            fixture.payments.create(
                context,
                'payout',
                input,
                randomUUID(),
                digestPaymentRequest('payout', input),
                false,
            ),
        ])

        expect(results.map((result) => result.status).sort()).toStrictEqual(['fulfilled', 'rejected'])
        const accepted = results.find((result) => result.status === 'fulfilled')
        const rejected = results.find((result) => result.status === 'rejected')
        if (!accepted || accepted.status !== 'fulfilled' || !rejected || rejected.status !== 'rejected') {
            throw new Error('Expected one accepted payout and one rejected payout')
        }
        expect(rejected.reason).toBeInstanceOf(ApplicationError)
        const expected =
            rejected.reason instanceof ConflictError
                ? new ConflictError()
                : new ApplicationError(409, 'Insufficient collateral')
        expect({ statusCode: rejected.reason.statusCode, message: rejected.reason.message }).toStrictEqual({
            statusCode: expected.statusCode,
            message: expected.message,
        })
        await expectCollateral(context, 0n, 1250n)
        await expectPaymentActivity(accepted.value, ['payout.created'])
        const state = await getPaymentState()
        expect({
            payments: state.payments.length,
            transactions: state.transactions.length,
            jobs: state.jobs.length,
            audits: state.audits.length,
        }).toStrictEqual({ payments: 2, transactions: 2, jobs: 2, audits: 3 })
        expect(state.payments.find((payment) => payment.type === 'payout')?.id).toBe(accepted.value.id)
    })

    it.each(['collection', 'payout'] as const)(
        'reads numeric %s amounts and isolates payments and transactions between applications',
        async (type) => {
            const account = type === 'payout' ? await givenFundedPaymentApplication() : await givenPaymentApplication()
            const { application, apiKey } = await givenPartnerApplication(
                fixture,
                account.partnerApiKey,
                'Other checkout',
            )
            const otherContext = { partnerId: account.context.partnerId, applicationId: application.id }
            if (type === 'payout') {
                await fixture.database.application.update({
                    where: { id: application.id },
                    data: { collateral: 5000n },
                })
            }
            const payment = await givenPayment(
                account.context,
                type,
                givenPaymentInput({ amount: type === 'collection' ? Number.MAX_SAFE_INTEGER - 1 : 1250 }),
            )
            const otherPayment = await givenPayment(
                otherContext,
                type,
                givenPaymentInput({ reference: 'other-invoice' }),
            )
            const transactions = await fixture.database.transaction.findMany({
                where: { applicationId: account.context.applicationId },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            })
            const transaction = transactions.find((transaction) => transaction.paymentId === payment.id)
            if (!transaction) {
                throw new Error('Expected a transaction for the payment')
            }
            const transactionResponses = transactions.map((transaction) => ({
                ...transaction,
                amount: Number(transaction.amount) / 100,
                feeAmount: Number(transaction.feeAmount) / 100,
                createdAt: transaction.createdAt.toISOString(),
            }))

            await expectHttp(fixture.request('GET', `/${type}s/${payment.id}`, undefined, account.headers), 200, {
                message: 'Ok',
                data: { [type]: paymentResponse(payment) },
            })
            await expectHttp(fixture.request('GET', `/${type}s`, undefined, account.headers), 200, {
                message: 'Ok',
                data: { [`${type}s`]: [paymentResponse(payment)] },
            })
            await expectHttp(fixture.request('GET', `/${type}s/${otherPayment.id}`, undefined, account.headers), 404, {
                message: 'Not found',
            })
            await expectHttp(
                fixture.request('GET', `/${type}s/${payment.id}`, undefined, { 'x-api-key': apiKey }),
                404,
                { message: 'Not found' },
            )
            await expectHttp(
                fixture.request(
                    'GET',
                    `/${type === 'collection' ? 'payouts' : 'collections'}/${payment.id}`,
                    undefined,
                    account.headers,
                ),
                404,
                { message: 'Not found' },
            )
            await expectHttp(fixture.request('GET', '/transactions', undefined, account.headers), 200, {
                message: 'Ok',
                data: { transactions: transactionResponses },
            })
            await expectHttp(
                fixture.request('GET', `/transactions/${transaction.id}`, undefined, account.headers),
                200,
                {
                    message: 'Ok',
                    data: {
                        transaction: {
                            ...transaction,
                            amount: payment.amount / 100,
                            feeAmount: payment.feeAmount / 100,
                            createdAt: transaction.createdAt.toISOString(),
                        },
                    },
                },
            )
            await expectHttp(
                fixture.request('GET', `/transactions/${transaction.id}`, undefined, { 'x-api-key': apiKey }),
                404,
                { message: 'Not found' },
            )
        },
    )

    describe.each(['collection', 'payout'] as const)('disabled %s HTTP submission', (type) => {
        it.each(['airtel', 'mtn'] as const)(
            'returns 503 for valid %s instructions without writes or reservations',
            async (operator) => {
                const { context, headers } = await givenFundedPaymentApplication()
                const state = await getPaymentState()

                await expectHttp(
                    fixture.request('POST', `/${type}s`, givenPaymentInput({ operator }), {
                        ...headers,
                        'idempotency-key': randomUUID(),
                    }),
                    503,
                    { message: `${operator} provider is not configured` },
                )

                await expect(getPaymentState()).resolves.toStrictEqual(state)
                await expectCollateral(context, 5000n, 0n)
            },
        )
    })

    it.each(['airtel', 'mtn'] as const)(
        'returns 503 for %s webhooks without crediting collections or settling payout reservations',
        async (operator) => {
            const { context, headers } = await givenFundedPaymentApplication()
            const collection = await givenPayment(context, 'collection', givenPaymentInput({ operator }))
            const payout = await givenPayment(context, 'payout', givenPaymentInput({ operator }))
            const state = await getPaymentState()

            for (const payment of [collection, payout]) {
                await expectHttp(
                    fixture.request(
                        'POST',
                        givenProviderCallbackPath(operator, payment.type),
                        givenNotification(payment),
                        headers,
                    ),
                    503,
                    { message: `${operator} provider is not configured` },
                )
                await expect(getPaymentState()).resolves.toStrictEqual(state)
            }
            await expectCollateral(context, 3750n, 1250n)
        },
    )
})
