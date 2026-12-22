import { ConsoleLogger } from '@nestjs/common'

class PartnerLogger extends ConsoleLogger {
    protected stringifyJsonLogObject(logObject: Record<string, unknown>) {
        return super.stringifyJsonLogObject({
            ...logObject,
            timestamp: new Date(logObject.timestamp as number).toISOString(),
        })
    }
}

export function createLogger(context = 'partners') {
    return new PartnerLogger({
        context,
        json: true,
        colors: false,
        forceConsole: true,
        logLevels: ['log', 'warn', 'error'],
    })
}

export const logger = createLogger()
