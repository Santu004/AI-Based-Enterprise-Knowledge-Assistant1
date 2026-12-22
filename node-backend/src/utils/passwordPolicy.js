import { AppError } from "./AppError.js";
import { commonPasswords } from "./commonPasswords.js";

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;

export const validateNewPassword = (password) => {
    if (typeof password !== "string") {
        return { valid: false, message: "New password is required" };
    }

    const codePointCount = Array.from(password).length;
    if (codePointCount < PASSWORD_MIN_LENGTH) {
        return {
            valid: false,
            message: `New password must be at least ${PASSWORD_MIN_LENGTH} characters long`,
        };
    }

    const byteLength = Buffer.byteLength(password, "utf8");
    if (byteLength > PASSWORD_MAX_BYTES) {
        return {
            valid: false,
            message: `New password must be at most ${PASSWORD_MAX_BYTES} bytes long`,
        };
    }

    const lowerRaw = password.toLowerCase();
    const lowerTrimmed = lowerRaw.trim();
    if (commonPasswords.has(lowerRaw) || commonPasswords.has(lowerTrimmed)) {
        return {
            valid: false,
            message: "New password is too common. Please choose a stronger password",
        };
    }

    return { valid: true };
};

export const assertValidNewPassword = (password) => {
    const result = validateNewPassword(password);
    if (!result.valid) {
        throw new AppError(result.message, 400);
    }
};
