import { constants, createCipheriv, createPublicKey, publicEncrypt, randomBytes } from 'node:crypto'

export function airtelPublicKey(value: string) {
    if (value.includes('-----BEGIN')) {
        const publicKey = createPublicKey(value)
        if (publicKey.asymmetricKeyType !== 'rsa') {
            throw new Error()
        }
        return publicKey
    }
    const encodedKey = Buffer.from(value, 'base64')
    if (encodedKey.toString('base64') !== value) {
        throw new Error()
    }
    let publicKey
    try {
        publicKey = createPublicKey({ key: encodedKey, format: 'der', type: 'spki' })
    } catch {
        publicKey = createPublicKey({ key: encodedKey, format: 'der', type: 'pkcs1' })
    }
    if (publicKey.asymmetricKeyType !== 'rsa') {
        throw new Error()
    }
    return publicKey
}

export function encryptAirtelPin(pin: string, publicKey: string): string {
    return publicEncrypt(
        { key: airtelPublicKey(publicKey), padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(pin),
    ).toString('base64')
}

export function signAirtelRequest(body: string, publicKey: string) {
    const encryptionKey = randomBytes(32)
    const initializationVector = randomBytes(16)
    const cipher = createCipheriv('aes-256-cbc', encryptionKey, initializationVector)
    const signature = Buffer.concat([cipher.update(body, 'utf8'), cipher.final()]).toString('base64')
    const encryptedKey = publicEncrypt(
        { key: airtelPublicKey(publicKey), padding: constants.RSA_PKCS1_PADDING },
        Buffer.from(`${encryptionKey.toString('base64')}:${initializationVector.toString('base64')}`),
    ).toString('base64')
    return { 'x-signature': signature, 'x-key': encryptedKey }
}
