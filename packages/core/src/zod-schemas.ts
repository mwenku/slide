import { z } from 'zod'

export const AdminPartnerParams = z.object({ partnerId: z.uuid() }).strict()

export const GetAdminPartnersQueryParams = z
    .object({
        limit: z
            .string()
            .regex(/^[1-9]\d*$/)
            .transform(Number)
            .pipe(z.number().int().max(100))
            .default(20),
        cursor: z.string().min(1).max(512).optional(),
    })
    .strict()

export const PatchAdminPartnerRequest = z
    .object({
        name: z.string().trim().min(1).max(120).optional(),
        email: z.email().max(254).optional(),
        active: z.boolean().optional(),
    })
    .strict()
    .refine((input) => Object.values(input).some((value) => value !== undefined), {
        message: 'At least one field is required',
    })

export const PartnerCursorSchema = z
    .object({
        id: z.uuid(),
        createdAt: z.iso.datetime({ precision: 3 }),
    })
    .strict()
