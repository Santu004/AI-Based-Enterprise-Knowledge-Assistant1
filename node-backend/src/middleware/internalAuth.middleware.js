import crypto from "crypto";
import { envConfig } from "../config/envConfig.js";
import { AppError } from "../utils/AppError.js";

export const verifyInternalKey = (req, res, next) => {
    const expectedKey = envConfig.INTERNAL_API_KEY;
    if (!expectedKey) {
        throw new AppError("Internal authentication is not configured", 500);
    }

    const providedKey = req.get("X-Internal-Key");
    if (!providedKey || typeof providedKey !== "string") {
        throw new AppError("Invalid or missing internal API key", 401);
    }

    const providedBuf = Buffer.from(providedKey, "utf8");
    const expectedBuf = Buffer.from(expectedKey, "utf8");

    if (
        providedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
        throw new AppError("Invalid or missing internal API key", 401);
    }

    next();
};
