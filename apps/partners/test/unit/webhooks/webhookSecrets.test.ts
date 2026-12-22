import { createCipheriv, createDecipheriv } from 'node:crypto'
import { ServiceUnavailableError } from '../../../../../packages/core/src/errors'
import { decryptWebhookSecret, encryptWebhookSecret } from '../../../src/clients/webhookSecrets'
import { logger } from '../../../src/logger'

jest.mock('../../../src/logger', () => ({
    logger: { log: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))

const mockedLogger = jest.mocked(logger)

const encryptionKey = '00'.repeat(32)
const secret = 'webhook-secret'

function givenEncryptionKey(configuration: string | undefined) {
    if (configuration === undefined) {
        delete process.env.WEBHOOK_ENCRYPTION_KEY
        return
    }
    process.env.WEBHOOK_ENCRYPTION_KEY = configuration
}

function givenPayload(encrypted: string) {
    return Buffer.from(encrypted.slice(3), 'base64url')
}

function givenEncodedPayload(payload: Buffer) {
    return `v1.${payload.toString('base64url')}`
}

function givenEncryptedSecret(plaintext = secret) {
    const initializationVector = Buffer.alloc(12, 255)
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(encryptionKey, 'hex'), initializationVector, {
        authTagLength: 16,
    })
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])

    return givenEncodedPayload(Buffer.concat([initializationVector, cipher.getAuthTag(), ciphertext]))
}

function givenError(operation: () => string) {
    try {
        operation()
    } catch (error) {
        if (!(error instanceof Error)) {
            throw error
        }
        return error
    }
    throw new Error('Expected operation to fail')
}

function expectInvalidEncryptedSecret(encrypted: string) {
    const error = givenError(() => decryptWebhookSecret(encrypted))

    expect(error.constructor).toBe(Error)
    expect(error.message).toBe('Invalid encrypted webhook secret')
    expect(Object.getOwnPropertyNames(error).sort()).toStrictEqual(['message', 'stack'])
    expect(mockedLogger.warn.mock.calls).toStrictEqual([[{ message: 'Encrypted webhook secret rejected' }]])
    expect(mockedLogger.error.mock.calls).toStrictEqual([])
}

describe('webhook secrets', () => {
    let originalEncryptionKey: string | undefined

    beforeEach(() => {
        jest.resetAllMocks()
        originalEncryptionKey = process.env.WEBHOOK_ENCRYPTION_KEY
        givenEncryptionKey(encryptionKey)
    })

    afterEach(() => {
        givenEncryptionKey(originalEncryptionKey)
    })

    describe('encryptWebhookSecret', () => {
        it.each(['', secret, ' secret with spaces\n', '秘密🔒', secret.repeat(100)])(
            'roundtrips the complete secret %p in a canonical envelope',
            (plaintext) => {
                const encrypted = encryptWebhookSecret(plaintext)
                const payload = givenPayload(encrypted)

                expect(encrypted).toBe(givenEncodedPayload(payload))
                expect(payload.length).toBe(28 + Buffer.byteLength(plaintext, 'utf8'))
                expect(decryptWebhookSecret(encrypted)).toBe(plaintext)
                expect(mockedLogger.warn.mock.calls).toStrictEqual([])
            },
        )

        it('produces AES-256-GCM ciphertext with a 12-byte IV and a 16-byte authentication tag', () => {
            const encrypted = encryptWebhookSecret(secret)
            const payload = givenPayload(encrypted)
            const decipher = createDecipheriv(
                'aes-256-gcm',
                Buffer.from(encryptionKey, 'hex'),
                payload.subarray(0, 12),
                { authTagLength: 16 },
            )
            decipher.setAuthTag(payload.subarray(12, 28))

            expect(Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8')).toBe(
                secret,
            )
        })

        it('uses a fresh random IV for each encryption of the same secret', () => {
            const firstEncrypted = encryptWebhookSecret(secret)
            const secondEncrypted = encryptWebhookSecret(secret)

            expect(secondEncrypted).not.toBe(firstEncrypted)
            expect(givenPayload(secondEncrypted).subarray(0, 12).toString('hex')).not.toBe(
                givenPayload(firstEncrypted).subarray(0, 12).toString('hex'),
            )
            expect(decryptWebhookSecret(firstEncrypted)).toBe(secret)
            expect(decryptWebhookSecret(secondEncrypted)).toBe(secret)
        })

        it.each(['af'.repeat(32), 'AF'.repeat(32), 'aF'.repeat(32)])(
            'accepts a complete hexadecimal master key %p',
            (configuration) => {
                givenEncryptionKey(configuration)
                const encrypted = encryptWebhookSecret(secret)

                givenEncryptionKey(configuration.toUpperCase())

                expect(decryptWebhookSecret(encrypted)).toBe(secret)
            },
        )
    })

    describe('decryptWebhookSecret', () => {
        it.each(['', secret, '秘密🔒'])('decrypts an independently encrypted complete secret %p', (plaintext) => {
            expect(decryptWebhookSecret(givenEncryptedSecret(plaintext))).toBe(plaintext)
        })

        it.each([0, 11, 12, 27, 28, 41])(
            'rejects tampering at payload byte %i with only the generic error',
            (offset) => {
                const payload = givenPayload(givenEncryptedSecret())
                payload[offset] ^= 1

                expectInvalidEncryptedSecret(givenEncodedPayload(payload))
            },
        )

        it('rejects ciphertext encrypted under a different valid master key', () => {
            const encrypted = givenEncryptedSecret()
            givenEncryptionKey('11'.repeat(32))

            expectInvalidEncryptedSecret(encrypted)
        })

        it('reads a changed master key instead of retaining a cached key', () => {
            const encrypted = encryptWebhookSecret(secret)
            givenEncryptionKey('11'.repeat(32))

            expectInvalidEncryptedSecret(encrypted)

            givenEncryptionKey(encryptionKey)

            expect(decryptWebhookSecret(encrypted)).toBe(secret)
        })

        it.each([
            '',
            secret,
            'v1',
            'v1.',
            `v2.${givenEncryptedSecret().slice(3)}`,
            `V1.${givenEncryptedSecret().slice(3)}`,
            givenEncryptedSecret().slice(3),
            ` ${givenEncryptedSecret()}`,
            `${givenEncryptedSecret()} `,
            `${givenEncryptedSecret()}\n`,
            `${givenEncryptedSecret()}\r\n`,
            `${givenEncryptedSecret()}.extra`,
            `${givenEncryptedSecret()}!`,
            `${givenEncryptedSecret()}=`,
            `v1.${givenPayload(givenEncryptedSecret()).toString('base64')}`,
            givenEncodedPayload(Buffer.alloc(11)),
            givenEncodedPayload(Buffer.alloc(12)),
            givenEncodedPayload(Buffer.alloc(27)),
        ])('rejects malformed or noncanonical ciphertext %p', (encrypted) => {
            expectInvalidEncryptedSecret(encrypted)
        })

        it('rejects noncanonical unused base64url bits even when they decode to the authenticated payload', () => {
            const encrypted = givenEncryptedSecret('')
            const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
            const lastCharacter = encrypted[encrypted.length - 1]
            const noncanonical = encrypted.slice(0, -1) + alphabet[alphabet.indexOf(lastCharacter) + 1]

            expect(givenPayload(noncanonical)).toStrictEqual(givenPayload(encrypted))
            expect(decryptWebhookSecret(encrypted)).toBe('')
            expectInvalidEncryptedSecret(noncanonical)
        })

        it.each([-1, 1])('rejects a ciphertext whose payload length is changed by %i byte', (change) => {
            const payload = givenPayload(givenEncryptedSecret())
            const changedPayload =
                change < 0 ? payload.subarray(0, payload.length - 1) : Buffer.concat([payload, Buffer.alloc(1)])

            expectInvalidEncryptedSecret(givenEncodedPayload(changedPayload))
        })
    })

    describe.each([
        { name: 'encryptWebhookSecret', operation: encryptWebhookSecret, input: secret },
        { name: 'decryptWebhookSecret', operation: decryptWebhookSecret, input: givenEncryptedSecret() },
    ])('$name configuration', ({ operation, input }) => {
        it.each([
            undefined,
            '',
            '0'.repeat(63),
            '0'.repeat(65),
            'g'.repeat(64),
            ' '.repeat(64),
            ` ${encryptionKey}`,
            `${encryptionKey} `,
            `${encryptionKey}\n`,
            `${encryptionKey}\r\n`,
            `${encryptionKey.slice(0, 63)}\n`,
            `0x${'0'.repeat(62)}`,
        ])('rejects missing or invalid configuration %p with the exact core 503 error', (configuration) => {
            givenEncryptionKey(configuration)
            const error = givenError(() => operation(input))

            expect(error.constructor).toBe(ServiceUnavailableError)
            expect(error.message).toBe('Service unavailable')
            expect({ ...error }).toStrictEqual({ statusCode: 503 })
            expect(Object.getOwnPropertyNames(error).sort()).toStrictEqual(['message', 'stack', 'statusCode'])
            expect(mockedLogger.warn.mock.calls).toStrictEqual([
                [{ message: 'Webhook encryption key configuration rejected' }],
            ])
            expect(mockedLogger.error.mock.calls).toStrictEqual([])
        })
    })
})
