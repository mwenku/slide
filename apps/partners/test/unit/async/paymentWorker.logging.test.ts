import { logger } from '../../../src/logger'
import { givenClaimedJob, givenPayment, givenProviderWorker, workerTime } from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

function givenLoggedSubmission() {
    const log = jest.fn()
    const warn = jest.fn()
    logger.log = log
    logger.warn = warn
    const fixture = givenProviderWorker()
    const job = givenClaimedJob(fixture)
    const payment = givenPayment()
    fixture.database.payment.findUnique.mockResolvedValueOnce(payment)
    fixture.database.payment.updateMany.mockResolvedValueOnce({ count: 1 })
    fixture.providers.get.mockReturnValueOnce(fixture.provider)
    return { ...fixture, job, payment, log, warn }
}

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(workerTime)
})

afterEach(() => {
    jest.useRealTimers()
})

describe('payment worker flow logging', () => {
    it('records each action before claiming, submitting, applying, and completing a payment job', async () => {
        const fixture = givenLoggedSubmission()
        fixture.provider.collect.mockResolvedValueOnce({ reference: 'provider-reference', status: 'successful' })

        await fixture.worker.processNext()

        expect(fixture.log.mock.calls).toStrictEqual([
            [{ message: 'Claiming payment worker job', jobId: fixture.job.id, jobType: 'submitPayment', attempts: 1 }],
            [{ message: 'Processing payment submission job', jobId: fixture.job.id, paymentId: fixture.payment.id }],
            [
                {
                    message: 'Submitting payment to provider',
                    paymentId: fixture.payment.id,
                    operator: 'airtel',
                    paymentType: 'collection',
                },
            ],
            [{ message: 'Applying provider payment result', paymentId: fixture.payment.id, status: 'successful' }],
            [{ message: 'Completing payment worker job', jobId: fixture.job.id, jobType: 'submitPayment' }],
        ])
        expect(fixture.warn.mock.calls).toStrictEqual([])
    })

    it('records the uncertain-payment and retry flows without logging the provider error', async () => {
        const fixture = givenLoggedSubmission()
        fixture.provider.collect.mockRejectedValueOnce(new Error('private-provider-credential'))

        await fixture.worker.processNext()

        expect(fixture.warn.mock.calls).toStrictEqual([
            [
                {
                    message: 'Marking payment status unknown after a provider operation failed',
                    paymentId: fixture.payment.id,
                },
            ],
            [{ message: 'Scheduling payment job retry', jobId: fixture.job.id, jobType: 'submitPayment', attempts: 1 }],
        ])
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[fixture.payment.id]])
        expect(fixture.payments.applyProviderNotification.mock.calls).toStrictEqual([])
    })
})
