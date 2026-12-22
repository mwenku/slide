import { logger as serviceLogger } from '../../src/logger'
import { createLogger, logger } from '../../utils/logger'

const originalConsole = { log: console.log, error: console.error }
const timestamp = new Date('2026-12-22T12:00:00.000Z').getTime()

function givenLoggerOutput(context = 'partners') {
    const output = jest.fn()
    console.log = output
    console.error = output
    return { logger: createLogger(context), output }
}

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(timestamp)
})

afterEach(() => {
    Object.assign(console, originalConsole)
    jest.useRealTimers()
})

describe('partner logger', () => {
    it.each(['log', 'warn', 'error'] as const)('writes a complete %s JSON event with context and time', (level) => {
        const { logger, output } = givenLoggerOutput('partners.worker')
        const message = { message: 'Processing payment job', jobId: 'job-123' }

        logger[level](message)

        expect(output.mock.calls).toStrictEqual([
            [
                JSON.stringify({
                    level,
                    pid: process.pid,
                    timestamp,
                    message,
                    context: 'partners.worker',
                }),
            ],
        ])
    })

    it('keeps routine debug events disabled by default', () => {
        const { logger, output } = givenLoggerOutput()

        logger.debug({ message: 'No payment worker job is available' })

        expect(output.mock.calls).toStrictEqual([])
    })

    it('can enable debug events when investigating a flow', () => {
        const { logger, output } = givenLoggerOutput()
        const message = { message: 'Reusing cached operator token', operator: 'mtn' }
        logger.setLogLevels(['debug'])

        logger.debug(message)

        expect(output.mock.calls).toStrictEqual([
            [
                JSON.stringify({
                    level: 'debug',
                    pid: process.pid,
                    timestamp,
                    message,
                    context: 'partners',
                }),
            ],
        ])
    })

    it('uses the same logger instance through the existing service import', () => {
        expect(serviceLogger).toBe(logger)
    })
})
