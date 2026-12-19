import { redisClient } from "../config/redisDB.js";
import { AppError } from "../utils/AppError.js";

const getClientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";

export const createRateLimiter = ({
    windowSeconds,
    maxRequests,
    keyPrefix,
    keyGenerator = getClientIp,
    failClosed = false,
}) => {
    const unavailableBody = {
        message: "Authentication service temporarily unavailable. Please try again shortly.",
    };

    return async (req, res, next) => {
        if (!redisClient || (typeof redisClient.isReady === "boolean" && !redisClient.isReady)) {
            if (failClosed) {
                console.error(`Rate limiter (${keyPrefix}) blocked request: Redis client is not ready`);
                return res.status(503).json(unavailableBody);
            }
            console.warn(`Rate limiter (${keyPrefix}) skipped: Redis client is not ready`);
            return next();
        }

        const identifier = keyGenerator(req);
        const key = `ratelimit:${keyPrefix}:${identifier}`;

        let count;
        try {
            count = await redisClient.incr(key);
            if (count === 1) {
                await redisClient.expire(key, windowSeconds);
            }
        } catch (error) {
            if (failClosed) {
                console.error(`Rate limiter (${keyPrefix}) failed closed:`, error.message);
                return res.status(503).json(unavailableBody);
            }
            console.warn(`Rate limiter (${keyPrefix}) failed open:`, error.message);
            return next();
        }

        res.setHeader("X-RateLimit-Limit", String(maxRequests));
        res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxRequests - count)));

        if (count > maxRequests) {
            throw new AppError("Too many requests, please try again later", 429);
        }

        return next();
    };
};

// 10 requests / 15 min per IP (fail closed when Redis unavailable)
export const loginRateLimiter = createRateLimiter({
    windowSeconds: 15 * 60,
    maxRequests: 10,
    keyPrefix: "login",
    failClosed: true,
});

// 5 requests / 15 min per IP (fail closed when Redis unavailable)
export const otpAndResetRateLimiter = createRateLimiter({
    windowSeconds: 15 * 60,
    maxRequests: 5,
    keyPrefix: "otp-reset",
    failClosed: true,
});

// 30 requests / min per user (fallback to IP; fail open for chat availability)
export const chatRateLimiter = createRateLimiter({
    windowSeconds: 60,
    maxRequests: 30,
    keyPrefix: "chat-message",
    failClosed: false,
    keyGenerator: (req) => req.user?.userId || getClientIp(req),
});
