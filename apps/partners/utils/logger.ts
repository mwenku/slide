import { ConsoleLogger } from '@nestjs/common'

export function createLogger(context = 'partners') {
    return new ConsoleLogger({
        context,
        json: true,
        colors: false,
        forceConsole: true,
        logLevels: ['log', 'warn', 'error'],
    })
}

export const logger = createLogger()
