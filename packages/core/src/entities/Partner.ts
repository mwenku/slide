export type Partner = {
    id: string
    name: string
    email: string
    active: boolean
    createdAt: Date
}

export type PartnerCursor = {
    id: string
    createdAt: string
}

export type PartnerApiKey = {
    id: string
    digest: string
    createdAt: Date
}

export type UpdatePartner = {
    name?: string
    email?: string
    active?: boolean
}

export interface PartnerRepository {
    create(partner: Partner, apiKey: PartnerApiKey): Promise<Partner>
    get(partnerId: string): Promise<Partner | null>
    list(limit: number, cursor?: PartnerCursor): Promise<Partner[]>
    update(partnerId: string, input: UpdatePartner): Promise<Partner | null>
    rotateApiKey(partnerId: string, apiKey: PartnerApiKey): Promise<'rotated' | 'notFound' | 'inactive'>
}
