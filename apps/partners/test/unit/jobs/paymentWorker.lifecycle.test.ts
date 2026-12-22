import { logger } from '../../../src/logger'
import {
    expectRetriedJob,
    givenClaimedJob,
    givenDeferred,
    givenJobSelection,
    givenPayment,
    givenWorker,
    workerTime,
} from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/clients/webhookClient', () => ({ deliverPaymentWebhook: jest.fn() }))
jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const originalWorkerEnabled = process.env.WORKER_ENABLED

beforeEach(() => {
    jest.clearAllMocks()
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

function givenLifecycle() {
    const timer = { unref: jest.fn() }
    const schedule = jest.fn().mockReturnValueOnce(timer)
    const cancel = jest.fn()
    global.setInterval = schedule as unknown as typeof setInterval
    global.clearInterval = cancel as typeof clearInterval
    const tick = () => schedule.mock.calls[0][0]()
    return { ...givenWorker(), timer, schedule, cancel, tick }
}

function expectScheduled(fixture: ReturnType<typeof givenLifecycle>) {
    const callback = fixture.schedule.mock.calls[0][0]
    expect(typeof callback).toBe('function')
    expect(fixture.schedule.mock.calls).toStrictEqual([[callback, 1000]])
    expect(fixture.timer.unref.mock.calls).toStrictEqual([[]])
}

function expectSelections(fixture: ReturnType<typeof givenWorker>, count = 1) {
    const query = { where: givenJobSelection(), orderBy: [{ availableAt: 'asc' }, { id: 'asc' }] }
    expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual(Array.from({ length: count }, () => [query]))
}

describe('PaymentWorker lifecycle', () => {
    it('does not schedule work when WORKER_ENABLED is exactly false', async () => {
        process.env.WORKER_ENABLED = 'false'
        const fixture = givenLifecycle()

        expect(fixture.worker.onModuleInit()).toBeUndefined()
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expect(fixture.schedule.mock.calls).toStrictEqual([])
        expect(fixture.timer.unref.mock.calls).toStrictEqual([])
        expect(fixture.cancel.mock.calls).toStrictEqual([])
        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it.each([undefined, 'true', 'False', '0', ''])(
        'schedules an unreferenced one-second interval for WORKER_ENABLED %p',
        async (enabled) => {
            if (enabled !== undefined) {
                process.env.WORKER_ENABLED = enabled
            }
            const fixture = givenLifecycle()

            expect(fixture.worker.onModuleInit()).toBeUndefined()

            expectScheduled(fixture)
            expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([])
            await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()
            expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
            expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
        },
    )

    it('allows shutdown before initialization without cancelling a nonexistent interval', async () => {
        const fixture = givenLifecycle()

        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expect(fixture.schedule.mock.calls).toStrictEqual([])
        expect(fixture.cancel.mock.calls).toStrictEqual([])
        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('skips overlapping ticks and waits for the active operation after cancelling the interval', async () => {
        const fixture = givenLifecycle()
        const lookup = givenDeferred<null>()
        const stopped = jest.fn()
        fixture.database.outboxJob.findFirst.mockReturnValueOnce(lookup.promise)
        fixture.worker.onModuleInit()

        fixture.tick()
        fixture.tick()
        fixture.tick()
        const shutdown = fixture.worker.onModuleDestroy().then(stopped)
        await jest.advanceTimersByTimeAsync(0)

        expectScheduled(fixture)
        expectSelections(fixture)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(stopped.mock.calls).toStrictEqual([])
        lookup.resolve(null)
        await expect(shutdown).resolves.toBeUndefined()
        expect(stopped.mock.calls).toStrictEqual([[undefined]])
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('clears the active operation after success so the next tick can process again', async () => {
        const fixture = givenLifecycle()
        fixture.database.outboxJob.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
        fixture.worker.onModuleInit()

        fixture.tick()
        await jest.advanceTimersByTimeAsync(0)
        fixture.tick()
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expectScheduled(fixture)
        expectSelections(fixture, 2)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('logs only the sanitized operation failure and permits another tick after rejection', async () => {
        const fixture = givenLifecycle()
        fixture.database.outboxJob.findFirst
            .mockRejectedValueOnce(new Error('Database password: private-value'))
            .mockResolvedValueOnce(null)
        fixture.worker.onModuleInit()

        fixture.tick()
        await jest.advanceTimersByTimeAsync(0)
        fixture.tick()
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expectSelections(fixture, 2)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment worker operation failed']])
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
        expect(fixture.database.payment.findUnique.mock.calls).toStrictEqual([])
    })

    it('waits for an active rejected selection and completes shutdown after logging the sanitized failure', async () => {
        const fixture = givenLifecycle()
        const lookup = givenDeferred<null>()
        fixture.database.outboxJob.findFirst.mockReturnValueOnce(lookup.promise)
        fixture.worker.onModuleInit()
        fixture.tick()

        const shutdown = fixture.worker.onModuleDestroy()
        lookup.reject(new Error('Private database connection'))
        await expect(shutdown).resolves.toBeUndefined()

        expectSelections(fixture)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment worker operation failed']])
        expect(fixture.database.outboxJob.updateMany.mock.calls).toStrictEqual([])
    })

    it('does not log an operation failure when submission failure was handled by a job retry', async () => {
        const fixture = givenLifecycle()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())
        fixture.worker.onModuleInit()

        fixture.tick()
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expectSelections(fixture)
        expectRetriedJob(fixture, job)
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[job.paymentId]])
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('catches retry-write rejection during scheduled work so shutdown still completes', async () => {
        const fixture = givenLifecycle()
        const job = givenClaimedJob(fixture)
        fixture.database.payment.findUnique.mockResolvedValueOnce(givenPayment())
        fixture.database.outboxJob.updateMany.mockRejectedValueOnce(new Error('Private retry write failure'))
        fixture.worker.onModuleInit()

        fixture.tick()
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expectSelections(fixture)
        expectRetriedJob(fixture, job)
        expect(fixture.payments.markUnknown.mock.calls).toStrictEqual([[job.paymentId]])
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment worker operation failed']])
    })

    it('preserves an interval cancellation exception during shutdown', async () => {
        const fixture = givenLifecycle()
        const error = new Error('Interval cancellation failed')
        fixture.cancel.mockImplementationOnce(() => {
            throw error
        })
        fixture.worker.onModuleInit()

        await expect(fixture.worker.onModuleDestroy()).rejects.toBe(error)

        expectScheduled(fixture)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('preserves an initialization exception when the interval cannot be unreferenced', async () => {
        const fixture = givenLifecycle()
        const error = new Error('Interval unref failed')
        fixture.timer.unref.mockImplementationOnce(() => {
            throw error
        })

        expect(() => fixture.worker.onModuleInit()).toThrow(error)
        await expect(fixture.worker.onModuleDestroy()).resolves.toBeUndefined()

        expectScheduled(fixture)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(fixture.database.outboxJob.findFirst.mock.calls).toStrictEqual([])
    })

    it('preserves a logging exception while awaiting scheduled work during shutdown', async () => {
        const fixture = givenLifecycle()
        const error = new Error('Logging failed')
        fixture.database.outboxJob.findFirst.mockRejectedValueOnce(new Error('Private operation failure'))
        jest.mocked(logger.error).mockImplementationOnce(() => {
            throw error
        })
        fixture.worker.onModuleInit()

        fixture.tick()
        await expect(fixture.worker.onModuleDestroy()).rejects.toBe(error)

        expectSelections(fixture)
        expect(fixture.cancel.mock.calls).toStrictEqual([[fixture.timer]])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment worker operation failed']])
    })
})
