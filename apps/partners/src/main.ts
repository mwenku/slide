import { NestFactory } from '@nestjs/core'
import 'reflect-metadata'
import { AppModule } from './app.module'
import { logger } from './logger'

async function start() {
    logger.log({ message: 'Starting partner service' })
    const application = await NestFactory.create(AppModule, { bodyParser: true, rawBody: true, logger })
    application.setGlobalPrefix('v1')
    application.enableShutdownHooks()
    await application.listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
    logger.log({ message: 'Partner service is listening' })
}

void start()
