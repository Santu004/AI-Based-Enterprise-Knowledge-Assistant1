import { z } from "zod";

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

const optionalPositiveInt = (fieldName, maxValue) =>
    z.preprocess(
        (val) => (val === undefined || val === null || val === "" ? undefined : Number(val)),
        z
            .number()
            .int(`${fieldName} must be an integer`)
            .min(1, `${fieldName} must be at least 1`)
            .max(maxValue, `${fieldName} must be at most ${maxValue}`)
            .optional()
    );

export const chatIdParamsSchema = z.object({
    chatId: z.string({ error: "Chat ID is required" }).regex(objectIdRegex, "Invalid chat ID"),
});

export const createChatSchema = z.object({
    title: z.string().trim().max(120, "Title must be at most 120 characters").optional(),
    documentId: z.string().nullable().optional(),
});

export const sendMessageSchema = z.object({
    content: z
        .string({ error: "Message must be a string" })
        .trim()
        .min(1, "Message cannot be empty")
        .max(4000, "Message must be at most 4000 characters"),
    documentId: z.string().nullable().optional(),
});

export const renameChatSchema = z.object({
    title: z
        .string({ error: "Chat title must be a string" })
        .trim()
        .min(1, "Chat title must be between 1 and 120 characters")
        .max(120, "Chat title must be between 1 and 120 characters"),
});

export const chatPaginationQuerySchema = z.object({
    limit: optionalPositiveInt("limit", 100),
    before: z.string().trim().max(64, "Invalid before cursor").optional(),
});
