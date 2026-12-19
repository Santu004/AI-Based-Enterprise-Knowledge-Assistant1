import crypto from "node:crypto";
import { envConfig } from "../config/envConfig.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { AppError } from "../utils/AppError.js";

const sha256Buffer = (value) => crypto.createHash("sha256").update(value, "utf8").digest();

const authenticateUser = (req, res, next) => {
    const token = req.cookies?.accessToken;

    if (!token) {
        throw new AppError("Authentication required", 401);
    }

    let decoded;
    try {
        decoded = verifyAccessToken(token);
    } catch {
        throw new AppError("Invalid or expired access token", 401);
    }

    if (!decoded || typeof decoded.companyId !== "string" || !decoded.companyId.trim()) {
        throw new AppError("Invalid or expired access token", 401);
    }

    req.user = {
        ...decoded,
        companyId: decoded.companyId.trim(),
    };
    next();
};

const requireAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== "admin") {
        throw new AppError("Forbidden: admin access required", 403);
    }

    next();
};

const requireAdminSignupKey = (req, res, next) => {
    const expectedKey =
        typeof envConfig.ADMIN_SIGNUP_KEY === "string"
            ? envConfig.ADMIN_SIGNUP_KEY
            : "";
    const providedKey =
        typeof req.get === "function"
            ? req.get("x-signup-key")
            : req.headers?.["x-signup-key"] ?? req.headers?.["X-Signup-Key"];

    if (!expectedKey.trim() || typeof providedKey !== "string" || !providedKey) {
        throw new AppError("Forbidden", 403);
    }

    const expectedHash = sha256Buffer(expectedKey);
    const providedHash = sha256Buffer(providedKey);

    if (!crypto.timingSafeEqual(expectedHash, providedHash)) {
        throw new AppError("Forbidden", 403);
    }

    return next();
};

export {
    authenticateUser,
    requireAdmin,
    requireAdminSignupKey,
};
