import { NestFactory } from '@nestjs/core'
import 'reflect-metadata'
import { AppModule } from './app.module'
import { setupOpenApi } from './documentation/setupOpenApi'
import { logger } from './logger'

async function start() {
    logger.log({ message: 'Starting partner service' })
    const application = await NestFactory.create(AppModule, { bodyParser: true, rawBody: true, logger })
    application.setGlobalPrefix('v1')
    setupOpenApi(application.getHttpAdapter())
    application.enableShutdownHooks()
    await application.listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
    logger.log({ message: 'Partner service is listening' })
}

void start()
