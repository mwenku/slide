import { createDecipheriv, generateKeyPairSync } from 'node:crypto'
import { encryptAirtelPin, signAirtelRequest } from '../../../src/clients/airtel/airtelEncryption'
import { givenAirtelEncryptionKeys, givenDecryptedAirtelValue } from './givenAirtelClient'

it.each(['publicKey', 'encodedPublicKey'] as const)('encrypts the configured PIN using an RSA %s', (field) => {
    const encrypted = encryptAirtelPin('1234', givenAirtelEncryptionKeys()[field])

    expect(Buffer.from(encrypted, 'base64').length).toBe(256)
    expect(givenDecryptedAirtelValue(encrypted)).toBe('1234')
})

it.each(['', 'invalid', '----BEGIN PUBLIC KEY----'])('rejects malformed PIN key %j', (publicKey) => {
    expect(() => encryptAirtelPin('1234', publicKey)).toThrow()
})

it('rejects a non-RSA PIN key', () => {
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const publicKey = keys.publicKey.export({ format: 'pem', type: 'spki' }).toString()

    expect(() => encryptAirtelPin('1234', publicKey)).toThrow()
})

it('signs the exact body bytes using the documented AES and RSA envelope', () => {
    const body = '{"reference":"order-é","transaction":{"amount":1.25}}'
    const headers = signAirtelRequest(body, givenAirtelEncryptionKeys().encodedPublicKey)
    const [encryptionKey, initializationVector] = givenDecryptedAirtelValue(headers['x-key']).split(':')
    const key = Buffer.from(encryptionKey, 'base64')
    const vector = Buffer.from(initializationVector, 'base64')
    const decipher = createDecipheriv('aes-256-cbc', key, vector)
    const decrypted = Buffer.concat([decipher.update(Buffer.from(headers['x-signature'], 'base64')), decipher.final()])

    expect(key.length).toBe(32)
    expect(vector.length).toBe(16)
    expect(decrypted.toString('utf8')).toBe(body)
})

it('rejects signing with an invalid public key', () => {
    expect(() => signAirtelRequest('{"reference":"order-123"}', 'invalid')).toThrow()
})
