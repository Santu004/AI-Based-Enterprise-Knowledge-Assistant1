import crypto from "crypto";

export const TEMP_PASSWORD_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const buildTempPasswordState = (now = Date.now()) => {
    const baseMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    return {
        isFirstLogin: true,
        tempPasswordExpiresAt: new Date(baseMs + TEMP_PASSWORD_TTL_MS),
    };
};

const generatePassword = (length = 12) => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
    let password = "";

    for(let i=0; i<length; i++) {
        const idx = crypto.randomInt(0, chars.length);
        password += chars[idx];
    }

    return password;
};

export default generatePassword;