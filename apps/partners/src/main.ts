import { NestFactory } from '@nestjs/core'
import 'reflect-metadata'
import { AppModule } from './app.module'

async function start() {
    const application = await NestFactory.create(AppModule, { bodyParser: true, rawBody: true })
    application.setGlobalPrefix('v1')
    application.enableShutdownHooks()
    await application.listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
}

void start()
