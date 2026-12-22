import jwt from "jsonwebtoken";
import { envConfig } from "../config/envConfig.js";

export const isValidSessionVersion = (value) =>
    typeof value === "number" && Number.isInteger(value) && value >= 0;

const normalizeTokenPayload = (payload = {}) => {
    const normalized = { ...payload };
    if (normalized.companyId !== undefined && normalized.companyId !== null) {
        normalized.companyId = String(normalized.companyId);
    }
    return normalized;
};

export const generateAccessToken = (payload) => {
    return jwt.sign(
        normalizeTokenPayload(payload),
        envConfig.JWT_ACCESS_SECRET,
        {
            expiresIn: "15m",
        }
    );
};

export const generateRefreshToken = (payload) => {
    return jwt.sign(
        {
            ...normalizeTokenPayload(payload),
            jti: crypto.randomUUID(), // jti: JWT ID ( unique identifier for the token)
        },
        envConfig.JWT_REFRESH_SECRET,
        {
            expiresIn: "7d",
        }
    );
};

export const verifyAccessToken = (token) => {
    return jwt.verify(
        token,
        envConfig.JWT_ACCESS_SECRET
    );
};

export const verifyRefreshToken = (token) => {
    return jwt.verify(
        token,
        envConfig.JWT_REFRESH_SECRET
    );
};