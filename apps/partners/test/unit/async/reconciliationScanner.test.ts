import { ReconciliationScanner } from '../../../src/async/reconciliationScanner'
import type { RecoveryRepository } from '../../../src/async/recoveryRepository'
import { logger } from '../../../src/logger'
import { givenDeferred, workerTime } from './givenPaymentWorker'

jest.mock('../../../src/database', () => ({ Database: class {} }))
jest.mock('../../../src/logger', () => ({ logger: { error: jest.fn() } }))

const originalWorkerEnabled = process.env.WORKER_ENABLED

function givenScanner() {
    const recovery = { scanReconciliation: jest.fn() }
    return { scanner: new ReconciliationScanner(recovery as unknown as RecoveryRepository), recovery }
}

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

describe('ReconciliationScanner', () => {
    it('scans once per minute and stops scanning after shutdown', async () => {
        const fixture = givenScanner()
        fixture.recovery.scanReconciliation.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
        fixture.scanner.onModuleInit()

        await jest.advanceTimersByTimeAsync(59999)
        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([])
        await jest.advanceTimersByTimeAsync(60001)
        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([[], []])
        await fixture.scanner.onModuleDestroy()
        await jest.advanceTimersByTimeAsync(60000)

        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([[], []])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([])
    })

    it('does not schedule scans while the worker is disabled', async () => {
        process.env.WORKER_ENABLED = 'false'
        const fixture = givenScanner()
        fixture.scanner.onModuleInit()

        await jest.advanceTimersByTimeAsync(120000)
        await fixture.scanner.onModuleDestroy()

        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([])
        expect(jest.getTimerCount()).toBe(0)
    })

    it('skips overlapping scans and waits for the active scan during shutdown', async () => {
        const fixture = givenScanner()
        const operation = givenDeferred<void>()
        const stopped = jest.fn()
        fixture.recovery.scanReconciliation.mockReturnValueOnce(operation.promise)
        fixture.scanner.onModuleInit()
        await jest.advanceTimersByTimeAsync(180000)

        const shutdown = fixture.scanner.onModuleDestroy().then(stopped)
        await jest.advanceTimersByTimeAsync(0)
        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([[]])
        expect(stopped.mock.calls).toStrictEqual([])
        operation.resolve(undefined)
        await shutdown

        expect(stopped.mock.calls).toStrictEqual([[undefined]])
        expect(jest.getTimerCount()).toBe(0)
    })

    it('sanitizes a failed scan and permits the next scheduled scan', async () => {
        const fixture = givenScanner()
        fixture.recovery.scanReconciliation
            .mockRejectedValueOnce(new Error('Authorization: private-value'))
            .mockResolvedValueOnce(undefined)
        fixture.scanner.onModuleInit()

        await jest.advanceTimersByTimeAsync(120000)
        await fixture.scanner.onModuleDestroy()

        expect(fixture.recovery.scanReconciliation.mock.calls).toStrictEqual([[], []])
        expect(jest.mocked(logger.error).mock.calls).toStrictEqual([['Payment reconciliation scan failed']])
    })
})
