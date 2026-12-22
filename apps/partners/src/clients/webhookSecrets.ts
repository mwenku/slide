import { ServiceUnavailableError } from '@slide/core'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { logger } from '../logger'

function getEncryptionKey() {
    const encryptionKey = process.env.WEBHOOK_ENCRYPTION_KEY
    if (!encryptionKey || encryptionKey.length !== 64 || !/^[a-fA-F0-9]{64}$/.test(encryptionKey)) {
        logger.warn({ message: 'Webhook encryption key configuration rejected' })
        throw new ServiceUnavailableError()
    }
    return Buffer.from(encryptionKey, 'hex')
}

export function encryptWebhookSecret(secret: string): string {
    const encryptionKey = getEncryptionKey()
    const initializationVector = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', encryptionKey, initializationVector, { authTagLength: 16 })
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])

    return `v1.${Buffer.concat([initializationVector, cipher.getAuthTag(), ciphertext]).toString('base64url')}`
}

export function decryptWebhookSecret(encrypted: string): string {
    const encryptionKey = getEncryptionKey()
    try {
        if (!encrypted.startsWith('v1.')) {
            throw new Error()
        }
        const encodedPayload = encrypted.slice(3)
        const payload = Buffer.from(encodedPayload, 'base64url')
        if (payload.length < 28 || payload.toString('base64url') !== encodedPayload) {
            throw new Error()
        }
        const decipher = createDecipheriv('aes-256-gcm', encryptionKey, payload.subarray(0, 12), { authTagLength: 16 })
        decipher.setAuthTag(payload.subarray(12, 28))

        return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString('utf8')
    } catch {
        logger.warn({ message: 'Encrypted webhook secret rejected' })
        throw new Error('Invalid encrypted webhook secret')
    }
}
