import { logger as serviceLogger } from '../../src/logger'
import { createLogger, logger } from '../../utils/logger'

const originalConsole = { log: console.log, error: console.error }
const timestamp = '2026-12-22T12:00:00.829Z'

function givenLoggerOutput(context = 'partners') {
    const output = jest.fn()
    console.log = output
    console.error = output
    return { logger: createLogger(context), output }
}

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(timestamp))
})

afterEach(() => {
    Object.assign(console, originalConsole)
    jest.useRealTimers()
})

describe('partner logger', () => {
    it.each(['log', 'warn', 'error'] as const)(
        'writes a complete %s JSON event with context and ISO UTC time',
        (level) => {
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
        },
    )

    it('keeps routine debug events disabled by default', () => {
        const { logger, output } = givenLoggerOutput()

        logger.debug({ message: 'No payment worker job is available' })

        expect(output.mock.calls).toStrictEqual([])
    })

    it.each(['log', 'warn', 'error', 'debug'] as const)(
        'keeps %s events disabled when log levels are empty',
        (level) => {
            const { logger, output } = givenLoggerOutput()
            logger.setLogLevels([])

            logger[level]('Processing payment job')

            expect(output.mock.calls).toStrictEqual([])
        },
    )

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

    it('preserves nested business timestamps', () => {
        const { logger, output } = givenLoggerOutput()

        logger.log({
            timestamp: 1797942852829,
            payment: { timestamp: '2026-12-21T12:00:00+02:00' },
        })

        expect(output.mock.calls).toStrictEqual([
            [
                JSON.stringify({
                    level: 'log',
                    pid: process.pid,
                    timestamp,
                    message: {
                        timestamp: 1797942852829,
                        payment: { timestamp: '2026-12-21T12:00:00+02:00' },
                    },
                    context: 'partners',
                }),
            ],
        ])
    })

    it('keeps an error stack in a single JSON event', () => {
        const { logger, output } = givenLoggerOutput('partners.worker')
        const message = 'Payment worker operation failed'
        const stack = 'Error: Database unavailable\n    at processPayment (paymentWorker.ts:10:5)'

        logger.error(message, stack)

        expect(output.mock.calls).toStrictEqual([
            [
                JSON.stringify({
                    level: 'error',
                    pid: process.pid,
                    timestamp,
                    message,
                    context: 'partners.worker',
                    stack,
                }),
            ],
        ])
    })

    it('uses the same logger instance through the existing service import', () => {
        expect(serviceLogger).toBe(logger)
    })
})
