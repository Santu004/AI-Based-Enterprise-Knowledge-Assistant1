import { verifyAccessToken } from "../utils/jwt.js";
import { AppError } from "../utils/AppError.js";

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

    if (!decoded) {
        throw new AppError("Invalid or expired access token", 401);
    }

    req.user = decoded;
    next();
};

const requireAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== "admin") {
        throw new AppError("Forbidden: admin access required", 403);
    }

    next();
};

export {
    authenticateUser,
    requireAdmin,
};
