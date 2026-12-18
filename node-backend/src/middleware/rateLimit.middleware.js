import { redisClient } from "../config/redisDB.js";
import { AppError } from "../utils/AppError.js";

const getClientIp = (req) => req.ip || req.socket?.remoteAddress || "unknown";

export const createRateLimiter = ({
    windowSeconds,
    maxRequests,
    keyPrefix,
    keyGenerator = getClientIp,
}) => {
    return async (req, res, next) => {
        if (typeof redisClient?.isReady === "boolean" && !redisClient.isReady) {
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

// 10 requests / 15 min per IP
export const loginRateLimiter = createRateLimiter({
    windowSeconds: 15 * 60,
    maxRequests: 10,
    keyPrefix: "login",
});

// 5 requests / 15 min per IP
export const otpAndResetRateLimiter = createRateLimiter({
    windowSeconds: 15 * 60,
    maxRequests: 5,
    keyPrefix: "otp-reset",
});

// 30 requests / min per user (fallback to IP)
export const chatRateLimiter = createRateLimiter({
    windowSeconds: 60,
    maxRequests: 30,
    keyPrefix: "chat-message",
    keyGenerator: (req) => req.user?.userId || getClientIp(req),
});
