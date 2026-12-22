import { z } from "zod";
import { validateNewPassword } from "../utils/passwordPolicy.js";

const emailSchema = z
    .string({ error: "Email is required" })
    .trim()
    .toLowerCase()
    .min(1, "Email is required")
    .pipe(z.email("Invalid email address"));

const nonEmptyString = (label, maxLen) => {
    let schema = z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);
    if (maxLen) {
        schema = schema.max(maxLen, `${label} must be at most ${maxLen} characters`);
    }
    return schema;
};

export const adminSignupSchema = z.object({
    company_name: nonEmptyString("Company name", 120),
    name: z.string({ error: "Name is required" }).trim().min(2, "Name must be at least 2 characters").max(100, "Name must be at most 100 characters"),
    email: emailSchema,
});

export const adminCreateSchema = z.object({
    name: z.string({ error: "Name is required" }).trim().min(2, "Name must be at least 2 characters").max(100, "Name must be at most 100 characters"),
    email: emailSchema,
});

export const loginSchema = z.object({
    email: emailSchema,
    password: z.string({ error: "Password is required" }).min(1, "Password is required"),
});

export const forgotPasswordSchema = z.object({
    email: emailSchema,
});

export const verifyOtpSchema = z.object({
    email: emailSchema,
    otp: nonEmptyString("OTP", 20),
});

export const resetPasswordSchema = z
    .object({
        email: emailSchema,
        currentPassword: z.string().min(1, "Current password cannot be empty").optional(),
        resetToken: z.string().min(1, "Reset token cannot be empty").optional(),
        newPassword: z
            .string({ error: "New password is required" })
            .superRefine((val, ctx) => {
                const check = validateNewPassword(val);
                if (!check.valid) {
                    ctx.addIssue({
                        code: "custom",
                        message: check.message,
                    });
                }
            }),
    })
    .refine((data) => Boolean(data.currentPassword || data.resetToken), {
        message: "Current password or reset token is required",
        path: ["currentPassword"],
    })
    .refine((data) => !(data.currentPassword && data.resetToken), {
        message: "Provide either current password or reset token, not both",
        path: ["resetToken"],
    });
