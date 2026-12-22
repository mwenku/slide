import { digestApiKey } from '@slide/core'
import { generateApiKey } from '../../src/utils/apiKeys'
import { apiKeyPattern, givenStoredApiKey } from './givenPartner'

describe('generateApiKey', () => {
    it('returns the complete key and a digest record without plaintext', () => {
        const result = generateApiKey()

        expect(result).toStrictEqual({
            apiKey: expect.stringMatching(apiKeyPattern),
            record: givenStoredApiKey(result.apiKey),
        })
        expect(result.record.digest).not.toBe(result.apiKey)
    })

    it('does not reuse the key, digest, or record identifier on the next generation', () => {
        const firstResult = generateApiKey()
        const secondResult = generateApiKey()

        expect(firstResult).toStrictEqual({
            apiKey: expect.stringMatching(apiKeyPattern),
            record: givenStoredApiKey(firstResult.apiKey),
        })
        expect(secondResult).toStrictEqual({
            apiKey: expect.stringMatching(apiKeyPattern),
            record: givenStoredApiKey(secondResult.apiKey),
        })
        expect(secondResult.apiKey).not.toBe(firstResult.apiKey)
        expect(secondResult.record.digest).not.toBe(firstResult.record.digest)
        expect(secondResult.record.id).not.toBe(firstResult.record.id)
    })
})

describe('digestApiKey', () => {
    it.each([
        ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
        ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
        ['abcd', '88d4266fd4e6338d13b845fcf289579d209c897823b9217da3e161936f031589'],
        [`slide_sk_${'a'.repeat(64)}`, '7f7d9bf9d39a42d6ce1a3fbac7d99e8c0e43a6352487c638edca226104abeb6c'],
    ])('returns the exact SHA-256 digest for %p consistently', (apiKey, digest) => {
        expect(digestApiKey(apiKey)).toBe(digest)
        expect(digestApiKey(apiKey)).toBe(digest)
    })

    it('returns a different exact digest when the complete key changes', () => {
        const originalDigest = digestApiKey('abc')
        const changedDigest = digestApiKey('abcd')

        expect(originalDigest).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
        expect(changedDigest).toBe('88d4266fd4e6338d13b845fcf289579d209c897823b9217da3e161936f031589')
        expect(changedDigest).not.toBe(originalDigest)
    })
})
