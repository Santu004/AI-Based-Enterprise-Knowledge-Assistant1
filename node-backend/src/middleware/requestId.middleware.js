import crypto from "node:crypto";

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;

export const resolveRequestId = (rawHeader) => {
    if (typeof rawHeader === "string") {
        const trimmed = rawHeader.trim();
        if (SAFE_REQUEST_ID_RE.test(trimmed)) {
            return trimmed;
        }
    }
    return crypto.randomUUID();
};

export const requestIdMiddleware = (req, res, next) => {
    const incoming =
        typeof req.get === "function"
            ? req.get("x-request-id")
            : req.headers?.["x-request-id"] ?? req.headers?.["X-Request-ID"];

    const requestId = resolveRequestId(incoming);
    const startNs = process.hrtime.bigint();

    req.requestId = requestId;
    res.setHeader("X-Request-ID", requestId);

    if (typeof res.on === "function") {
        res.on("finish", () => {
            const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
            const rawPath = req.originalUrl || req.path || "/";
            const safePath = String(rawPath).split("?")[0];
            console.log(
                `${req.method} ${safePath} ${res.statusCode} ${durationMs.toFixed(1)}ms req=${requestId}`
            );
        });
    }

    next();
};
