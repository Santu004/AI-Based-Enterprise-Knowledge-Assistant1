import crypto from "node:crypto";
import mongoose from "mongoose";
import { envConfig } from "../config/envConfig.js";
import Admin from "../models/admin.schema.js";
import Company from "../models/company.schema.js";
import Employee from "../models/employee.schema.js";
import { isValidSessionVersion, verifyAccessToken } from "../utils/jwt.js";
import { AppError } from "../utils/AppError.js";

const sha256Buffer = (value) => crypto.createHash("sha256").update(value, "utf8").digest();

const authenticateUser = async (req, res, next) => {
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

    const rawCompanyId = typeof decoded?.companyId === "string" ? decoded.companyId.trim() : "";
    const rawUserId =
        typeof decoded?.userId === "string"
            ? decoded.userId.trim()
            : decoded?.userId
                ? String(decoded.userId).trim()
                : "";
    const role = decoded?.role;

    if (
        !rawCompanyId ||
        !rawUserId ||
        (role !== "admin" && role !== "employee") ||
        !isValidSessionVersion(decoded?.sv) ||
        !mongoose.isValidObjectId(rawCompanyId) ||
        !mongoose.isValidObjectId(rawUserId)
    ) {
        throw new AppError("Invalid or expired access token", 401);
    }

    const Model = role === "admin" ? Admin : Employee;
    let user;
    let company;
    try {
        [user, company] = await Promise.all([
            Model.findOne({ _id: rawUserId, companyId: rawCompanyId }),
            Company.findById(rawCompanyId),
        ]);
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }
        throw new AppError("Authentication service temporarily unavailable", 503);
    }

    const currentSessionVersion = user?.sessionVersion ?? 0;
    if (
        !user ||
        user.isActive === false ||
        user.isFirstLogin === true ||
        decoded.sv !== currentSessionVersion ||
        !company ||
        company.isActive === false
    ) {
        throw new AppError("Invalid or expired access token", 401);
    }

    req.user = {
        ...decoded,
        userId: rawUserId,
        companyId: rawCompanyId,
        role,
        sv: decoded.sv,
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
