import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { ServiceUnavailableError } from '@slide/core'
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import 'reflect-metadata'
import { AppModule } from '../../src/app.module'
import { AirtelClient } from '../../src/clients/airtel/airtelClient'
import { MtnClient } from '../../src/clients/mtn/mtnClient'
import { PaymentProviders } from '../../src/clients/paymentProviders'
import { Database } from '../../src/database'
import { PrismaPaymentRepository } from '../../src/repositories/paymentRepository'

function runDatabaseCommand(connection: URL, sql: string) {
    execFileSync('psql', ['-X', '--set', 'ON_ERROR_STOP=1', '--single-transaction'], {
        env: {
            ...process.env,
            PGHOST: connection.hostname.replace(/^\[|\]$/g, ''),
            PGPORT: connection.port || '5432',
            PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
            PGUSER: decodeURIComponent(connection.username),
            PGPASSWORD: decodeURIComponent(connection.password),
            PGCONNECT_TIMEOUT: '5',
        },
        input: sql,
        stdio: 'pipe',
        timeout: 15000,
    })
}

export async function givenPartnerApp() {
    const originalEnvironment = { ...process.env }
    const environmentPath = resolve(__dirname, '../../.env')
    const schema = `slide_integration_${randomUUID().replaceAll('-', '')}`
    let connection: URL | undefined
    let application: INestApplication | undefined
    let schemaCreated = false

    async function close() {
        try {
            await application?.close()
        } finally {
            try {
                if (schemaCreated && connection) {
                    runDatabaseCommand(connection, `DROP SCHEMA "${schema}" CASCADE`)
                }
            } finally {
                process.env = originalEnvironment
            }
        }
    }

    try {
        if (existsSync(environmentPath)) {
            process.env = { ...parseEnv(readFileSync(environmentPath, 'utf8')), ...originalEnvironment }
        }
        const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL
        if (!databaseUrl) {
            throw new Error('Set DATABASE_URL or TEST_DATABASE_URL to a local PostgreSQL database')
        }
        connection = new URL(databaseUrl)
        if (
            !['postgresql:', 'postgres:'].includes(connection.protocol) ||
            !['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname)
        ) {
            throw new Error('Integration tests require a local PostgreSQL database')
        }
        const migrationsPath = resolve(__dirname, '../../prisma/migrations')
        const migrations = readdirSync(migrationsPath, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .sort()
            .map((directory) => readFileSync(resolve(migrationsPath, directory, 'migration.sql'), 'utf8'))
            .join('\n')
        runDatabaseCommand(
            connection,
            `CREATE SCHEMA "${schema}"; SET LOCAL search_path TO "${schema}";\n${migrations}`,
        )
        schemaCreated = true

        connection.searchParams.set('schema', schema)
        process.env.DATABASE_URL = connection.toString()
        process.env.ADMIN_API_KEY = randomBytes(32).toString('hex')
        process.env.WEBHOOK_ENCRYPTION_KEY = randomBytes(32).toString('hex')
        process.env.WORKER_ENABLED = 'false'

        application = await NestFactory.create(AppModule, {
            logger: false,
            abortOnError: false,
            bodyParser: true,
            rawBody: true,
        })
        application.setGlobalPrefix('v1')
        await application.listen(0, '127.0.0.1')
        const baseUrl = await application.getUrl()
        const database = application.get(Database)
        const providers = application.get(PaymentProviders)
        const mtnClient = application.get(MtnClient)
        const airtelClient = application.get(AirtelClient)
        const getProvider: PaymentProviders['get'] = (operator) => {
            throw new ServiceUnavailableError(`${operator} provider is not configured`)
        }
        const getBasicUserInfo = async () => {
            throw new Error('A user lookup fixture is required for handler integration tests')
        }
        mtnClient.getBasicUserInfo = getBasicUserInfo
        airtelClient.getBasicUserInfo = getBasicUserInfo
        providers.get = getProvider

        return {
            database,
            providers,
            mtnClient,
            airtelClient,
            payments: application.get(PrismaPaymentRepository),
            adminHeaders: { Authorization: `Bearer ${process.env.ADMIN_API_KEY}` },
            async request(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
                const response = await fetch(`${baseUrl}/v1${path}`, {
                    method,
                    headers: { 'Content-Type': 'application/json', ...headers },
                    ...(body !== undefined && { body: JSON.stringify(body) }),
                })
                return { status: response.status, headers: response.headers, body: await response.json() }
            },
            async reset() {
                providers.get = getProvider
                mtnClient.getBasicUserInfo = getBasicUserInfo
                airtelClient.getBasicUserInfo = getBasicUserInfo
                await database.$executeRawUnsafe(`TRUNCATE TABLE "${schema}"."Partner" CASCADE`)
            },
            close,
        }
    } catch (error) {
        await close()
        throw error
    }
}

export type PartnerApp = Awaited<ReturnType<typeof givenPartnerApp>>

export async function givenPartner(application: PartnerApp, changes: Record<string, unknown> = {}) {
    const response = await application.request(
        'POST',
        '/admin/partners',
        {
            name: 'Slide Partner',
            email: 'partner@example.test',
            ...changes,
        },
        application.adminHeaders,
    )
    expect(response.status).toBe(200)
    return response.body.data
}

export async function givenPartnerApplication(application: PartnerApp, partnerApiKey: string, name = 'Checkout') {
    const response = await application.request('POST', '/apps', { name }, { 'x-api-key': partnerApiKey })
    expect(response.status).toBe(200)
    return response.body.data
}
