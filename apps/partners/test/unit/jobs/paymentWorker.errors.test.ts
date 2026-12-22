import { Prisma } from '@prisma/client'
import { logger } from '../../../src/logger'
import { givenWorker, workerTime } from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const originalWorkerEnabled = process.env.WORKER_ENABLED

beforeEach(() => {
    jest.resetAllMocks()
    jest.useFakeTimers().setSystemTime(workerTime)
    delete process.env.WORKER_ENABLED
})

afterEach(() => {
    jest.useRealTimers()
    if (originalWorkerEnabled === undefined) {
        delete process.env.WORKER_ENABLED
        return
    }
    process.env.WORKER_ENABLED = originalWorkerEnabled
})

function givenKnownRequestError(code: string) {
    return new Prisma.PrismaClientKnownRequestError('Database password: private-value', {
        code,
        clientVersion: '6.19.1',
        meta: { connection: 'private-connection' },
    })
}

function givenInitializationError(code?: string) {
    return new Prisma.PrismaClientInitializationError('Database password: private-value', '6.19.1', code)
}

async function givenWorkerFailure(error: unknown) {
    const fixture = givenWorker()
    fixture.database.outboxJob.findFirst.mockRejectedValueOnce(error).mockResolvedValueOnce(null)
    fixture.worker.onModuleInit()

    await jest.advanceTimersByTimeAsync(2000)
    await fixture.worker.onModuleDestroy()

    return fixture
}

describe('payment worker error diagnostics', () => {
    it.each([
        { error: givenKnownRequestError('P2021'), errorCode: 'P2021' },
        { error: givenKnownRequestError('P2022'), errorCode: 'P2022' },
        { error: givenInitializationError('P1001'), errorCode: 'P1001' },
        { error: givenInitializationError('P1000'), errorCode: 'P1000' },
    ])('logs only Prisma error code $errorCode and continues on the next tick', async ({ error, errorCode }) => {
        const fixture = await givenWorkerFailure(error)

        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([
            [{ message: 'Payment worker operation failed', errorCode }],
        ])
        expect(fixture.database.outboxJob.findFirst).toHaveBeenCalledTimes(2)
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
    })

    it.each([
        givenInitializationError(),
        givenKnownRequestError('private-value'),
        givenKnownRequestError('P2021\n'),
        givenInitializationError('P1001 private-password'),
        new Error('Database password: private-value'),
        { code: 'P2021', message: 'private-value' },
        'private-value',
        null,
    ])('keeps unrecognized errors sanitized for case %#', async (error) => {
        const fixture = await givenWorkerFailure(error)

        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment worker operation failed']])
        expect(fixture.database.outboxJob.findFirst).toHaveBeenCalledTimes(2)
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
    })
})
