import { z } from 'zod'
import { ValidationError } from '../errors'

export function validateInput<Value>(schema: z.ZodType<Value>, input: unknown): Value {
    const parsed = schema.safeParse(input)
    if (!parsed.success) {
        const validationErrors: Record<string, string[]> = {}
        for (const issue of parsed.error.issues) {
            const field = issue.path.join('.') || '_root'
            validationErrors[field] = [...(validationErrors[field] ?? []), issue.message]
        }
        throw new ValidationError(validationErrors)
    }
    return parsed.data
}
