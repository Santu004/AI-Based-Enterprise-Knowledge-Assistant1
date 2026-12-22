import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const optionalPositiveInt = (fieldName, maxValue) =>
    z.preprocess(
        (val) => (val === undefined || val === null || val === "" ? undefined : Number(val)),
        maxValue
            ? z.number().int(`${fieldName} must be an integer`).min(1, `${fieldName} must be at least 1`).max(maxValue, `${fieldName} must be at most ${maxValue}`).optional()
            : z.number().int(`${fieldName} must be an integer`).min(1, `${fieldName} must be at least 1`).optional()
    );

export const documentIdParamsSchema = z.object({
    id: z.string({ error: "Document ID is required" }).regex(objectIdRegex, "Invalid document ID"),
});

export const listDocumentsQuerySchema = z.object({
    page: optionalPositiveInt("page"),
    limit: optionalPositiveInt("limit", 100),
});
