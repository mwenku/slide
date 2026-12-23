import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { getDocumentationSettings, prepareGuide } from '../../scripts/documentation'
import { guidePages } from '../../scripts/guidePages'

const contentDirectory = resolve(__dirname, '../../content')

function givenSourceGuides() {
    return guidePages.map((page) => ({
        ...page,
        content: readFileSync(resolve(contentDirectory, page.source), 'utf8'),
    }))
}

describe('partner guide sources', () => {
    it('keeps every published guide in the consolidated content directory', () => {
        expect(guidePages.map(({ id, source }) => ({ id, source }))).toStrictEqual([
            { id: 'getting-started', source: 'getting-started.md' },
            { id: 'authentication', source: 'authentication.md' },
            { id: 'applications', source: 'applications.md' },
            { id: 'customer-lookup', source: 'customer-lookup.md' },
            { id: 'collections', source: 'collections.md' },
            { id: 'payouts', source: 'payouts.md' },
            { id: 'funding-and-balances', source: 'funding-and-balances.md' },
            { id: 'webhooks', source: 'webhooks.md' },
            { id: 'payment-statuses', source: 'payment-statuses.md' },
            { id: 'idempotency', source: 'idempotency.md' },
            { id: 'pagination', source: 'pagination.md' },
            { id: 'errors', source: 'errors.md' },
            { id: 'api-reference', source: 'api-reference.md' },
        ])
        expect(
            readdirSync(contentDirectory)
                .filter((name) => name.endsWith('.md'))
                .sort(),
        ).toStrictEqual(guidePages.map(({ source }) => source).sort())
    })

    it('prepares every source without leaving unresolved configuration placeholders', () => {
        for (const guide of givenSourceGuides()) {
            const content = prepareGuide(guide.content, getDocumentationSettings(), guide)

            expect(content.match(/\[(?:API_BASE_URL|ONBOARDING_CONTACT|AMOUNT_UNIT)\]/g)).toBeNull()
        }
    })

    it('does not link to unpublished guides or missing guide headings', () => {
        const guides = givenSourceGuides()
        const unresolvedLinks = []
        for (const guide of guides) {
            for (const [, link] of guide.content.matchAll(/\]\(([^)\s]+)\)/g)) {
                if (/^[a-z][a-z\d+.-]*:/i.test(link)) continue
                const [source, anchor] = link.split('#')
                const target = guides.find((page) => page.source === (source.replace(/^\.\//, '') || guide.source))
                const headings = [...(target?.content ?? '').matchAll(/^#{1,6}\s+(.+)$/gm)].map(([, heading]) =>
                    heading
                        .toLowerCase()
                        .replace(/[^\w\s-]/g, '')
                        .replace(/\s/g, '-'),
                )
                if (target && (!anchor || headings.includes(anchor))) continue
                unresolvedLinks.push({ source: guide.source, link })
            }
        }

        expect(unresolvedLinks).toStrictEqual([])
    })
})
