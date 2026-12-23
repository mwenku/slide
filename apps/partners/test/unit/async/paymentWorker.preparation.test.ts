import { ServiceUnavailableError } from '@slide/core'
import {
    expectCompletedJob,
    expectDeferredJob,
    expectRetriedJob,
    givenClaimedJob,
    givenNotification,
    givenPayment,
    givenProviderRequest,
    givenProviderWorker,
    givenSubmissionClaim,
    workerTime,
} from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))

function givenPreparedWorker(payment = givenPayment()) {
    const fixture = givenProviderWorker()
    const job = givenClaimedJob(fixture)
    const prepareSubmission = jest.fn()
    const submit = jest.fn()
    fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
    fixture.providers.get.mockReturnValueOnce({ ...fixture.provider, prepareSubmission })
    return { ...fixture, job, payment, prepareSubmission, submit }
}

function expectNoUnpreparedSubmission(fixture: ReturnType<typeof givenPreparedWorker>) {
    expect(fixture.provider.collect.mock.calls).toStrictEqual([])
    expect(fixture.provider.payout.mock.calls).toStrictEqual([])
}

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

describe.each(['collection', 'payout'] as const)('PaymentWorker %s preparation', (type) => {
    it('finishes preparation before marking submission and invoking the prepared financial request', async () => {
        const fixture = givenPreparedWorker(givenPayment({ type }))
        const result = { reference: fixture.payment.id, status: 'pending' as const }
        fixture.prepareSubmission.mockResolvedValueOnce(fixture.submit)
        fixture.database.payment.updateMany.mockResolvedValueOnce({ count: 1 })
        fixture.submit.mockResolvedValueOnce(result)

        await fixture.worker.processNext()

        expect(fixture.prepareSubmission.mock.calls).toStrictEqual([[givenProviderRequest(fixture.payment), type]])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(fixture.payment)]])
        expect(fixture.submit.mock.calls).toStrictEqual([[]])
        expect(fixture.prepareSubmission.mock.invocationCallOrder[0]).toBeLessThan(
            fixture.database.payment.updateMany.mock.invocationCallOrder[0],
        )
        expect(fixture.database.payment.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
            fixture.submit.mock.invocationCallOrder[0],
        )
        expectNoUnpreparedSubmission(fixture)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([
            [givenNotification(fixture.payment, result)],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([])
        expectDeferredJob(fixture, fixture.job)
    })

    it('keeps a failed authentication preparation safely unsubmitted and eligible for recovery', async () => {
        const fixture = givenPreparedWorker(givenPayment({ type, collateralReserved: type === 'payout' }))
        fixture.prepareSubmission.mockRejectedValueOnce(new ServiceUnavailableError('Operator authentication failed'))

        await fixture.worker.processNext()

        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.payment.submissionAttempted).toBe(false)
        expect(fixture.submit.mock.calls).toStrictEqual([])
        expectNoUnpreparedSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[fixture.payment.id]])
        expectRetriedJob(fixture, fixture.job)
    })

    it('does not invoke a prepared financial request after losing the submission claim', async () => {
        const fixture = givenPreparedWorker(givenPayment({ type }))
        fixture.prepareSubmission.mockResolvedValueOnce(fixture.submit)
        fixture.database.payment.updateMany.mockResolvedValueOnce({ count: 0 })

        await fixture.worker.processNext()

        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(fixture.payment)]])
        expect(fixture.submit.mock.calls).toStrictEqual([])
        expectNoUnpreparedSubmission(fixture)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expectRetriedJob(fixture, fixture.job)
    })

    it('retains the submitted marker after an uncertain prepared request failure', async () => {
        const fixture = givenPreparedWorker(givenPayment({ type, collateralReserved: type === 'payout' }))
        fixture.prepareSubmission.mockResolvedValueOnce(fixture.submit)
        fixture.database.payment.updateMany.mockImplementationOnce(async () => {
            fixture.payment.submissionAttempted = true
            return { count: 1 }
        })
        fixture.submit.mockRejectedValueOnce(new ServiceUnavailableError('Operator payment request timed out'))

        await fixture.worker.processNext()

        expect(fixture.payment.submissionAttempted).toBe(true)
        expect(fixture.payment.collateralReserved).toBe(type === 'payout')
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([[givenSubmissionClaim(fixture.payment)]])
        expect(fixture.submit.mock.calls).toStrictEqual([[]])
        expectNoUnpreparedSubmission(fixture)
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[fixture.payment.id]])
        expectRetriedJob(fixture, fixture.job)
    })

    it('never prepares or submits again for an already attempted payment', async () => {
        const fixture = givenPreparedWorker(givenPayment({ type, submissionAttempted: true, status: 'unknown' }))
        const result = { reference: fixture.payment.id, status: 'successful' as const }
        fixture.provider.getStatus.mockResolvedValueOnce(result)

        await fixture.worker.processNext()

        expect(fixture.prepareSubmission.mock.calls).toStrictEqual([])
        expect(fixture.submit.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.updateMany.mock.calls).toStrictEqual([])
        expectNoUnpreparedSubmission(fixture)
        expect(fixture.provider.getStatus.mock.calls).toStrictEqual([[fixture.payment.id, type]])
        expectCompletedJob(fixture, fixture.job)
    })
})
