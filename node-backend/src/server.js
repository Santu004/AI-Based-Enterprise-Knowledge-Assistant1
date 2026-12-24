import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import mongoose from "mongoose";

import connectMongoDB from "./config/mongoDB.js";
import { connectRedis, redisClient } from "./config/redisDB.js";
import { envConfig, validateStartupConfig } from "./config/envConfig.js";

import authRoutes from "./routes/auth.route.js";
import employeeRoutes from "./routes/employee.route.js";
import chatRoutes from "./routes/chat.route.js";
import documentRoutes from "./routes/document.route.js";
import internalRoutes from "./routes/internal.route.js";
import { requestIdMiddleware } from "./middleware/requestId.middleware.js";
import {
    cleanupStaleProcessingDocuments,
    startStaleProcessingCleanupTimer,
} from "./services/document.service.js";

// SHA-256 hash of the inline anti-FOUC theme bootstrap script in frontend/index.html.
const ANTI_FOUC_SCRIPT_HASH = "'sha256-LpEC3J9AvtbsMIIjthpCe7yHucPKgf2CULyAl1n8aBs='";

const resolveTrustProxy = (config) => {
    const raw = config.TRUST_PROXY_HOPS;
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        const parsed = Number(raw);
        return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    return config.NODE_ENV === "production" ? 1 : 0;
};

const buildHelmetMiddleware = (config) => {
    if (!config.SERVE_FRONTEND) {
        return helmet();
    }

    return helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                fontSrc: ["'self'", "https:", "data:"],
                formAction: ["'self'"],
                frameAncestors: ["'self'"],
                frameSrc: ["'self'"],
                imgSrc: ["'self'", "data:"],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                scriptSrc: ["'self'", ANTI_FOUC_SCRIPT_HASH],
                scriptSrcAttr: ["'none'"],
                styleSrc: ["'self'", "https:", "'unsafe-inline'"],
                upgradeInsecureRequests: config.NODE_ENV === "production" ? [] : null,
            },
        },
    });
};

export const createApp = (config = envConfig) => {
    const expressApp = express();
    const allowList = config.CORS_ORIGIN;

    expressApp.set("trust proxy", resolveTrustProxy(config));
    expressApp.use(requestIdMiddleware);
    expressApp.use(buildHelmetMiddleware(config));
    expressApp.use(cors({
        origin: allowList,
        credentials: true,
    }));

    expressApp.use(cookieParser());
    expressApp.use(express.json());

    // Health check endpoint (liveness)
    expressApp.get("/health", (req, res) => {
        res.status(200).json({ status: "ok" });
    });

    // Readiness check endpoint
    expressApp.get("/ready", (req, res) => {
        const isMongoReady = mongoose.connection.readyState === 1;
        const isRedisReady = Boolean(redisClient.isReady);

        if (!isMongoReady || !isRedisReady) {
            return res.status(503).json({ status: "not_ready" });
        }

        return res.status(200).json({ status: "ready" });
    });

    expressApp.use("/api/auth", authRoutes);
    expressApp.use("/api/employees", employeeRoutes);
    expressApp.use("/api/chats", chatRoutes);
    expressApp.use("/api/documents", documentRoutes);
    expressApp.use("/api/internal", internalRoutes);

    // Ensure unmatched /api/* requests always return JSON 404 (never SPA index.html).
    expressApp.use("/api", (req, res) => {
        res.status(404).json({
            success: false,
            message: "Route not found",
        });
    });

    if (config.SERVE_FRONTEND) {
        const distPath = path.resolve(config.FRONTEND_DIST_PATH);
        const indexHtmlPath = path.join(distPath, "index.html");

        if (!fs.existsSync(indexHtmlPath)) {
            console.error(
                `SERVE_FRONTEND is true, but frontend build was not found at ${indexHtmlPath}`
            );
        }

        expressApp.use(express.static(distPath));

        // Express 5-safe SPA fallback for unmatched HTML GET navigations.
        expressApp.use((req, res, next) => {
            if (req.method !== "GET") {
                return next();
            }
            if (
                req.path === "/api" ||
                req.path.startsWith("/api/") ||
                req.path === "/health" ||
                req.path === "/ready"
            ) {
                return next();
            }
            const accept = req.headers.accept || "";
            if (!accept.includes("text/html") && !accept.includes("*/*")) {
                return next();
            }
            if (!fs.existsSync(indexHtmlPath)) {
                return res.status(503).json({
                    success: false,
                    message: "Frontend build not found",
                });
            }
            return res.sendFile(indexHtmlPath);
        });
    }

    // Global error handler
    expressApp.use((err, req, res, next) => {
        const statusCode = err.statusCode || err.status || 500;
        const isOperationalError = Boolean(err.isOperational) || statusCode < 500;

        if (!isOperationalError || statusCode >= 500) {
            console.error(err);
        }

        if (isOperationalError) {
            return res.status(statusCode).json({
                success: false,
                message: err.message,
            });
        }

        return res.status(500).json({
            success: false,
            message: "Internal server error",
        });
    });

    return expressApp;
};

const app = createApp(envConfig);

const startServer = async () => {
    try {
        validateStartupConfig(envConfig);
        await connectMongoDB();
        await connectRedis();
        await cleanupStaleProcessingDocuments();
        startStaleProcessingCleanupTimer();

        app.listen(envConfig.PORT, () => {
            console.log(`Backend service is running on port ${envConfig.PORT}....`);
        });
    } catch (err) {
        console.error("Server connection failed...", err);
        process.exit(1);
    }
};

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isDirectRun =
    Boolean(entryFile) &&
    (process.platform === "win32"
        ? currentFile.toLowerCase() === entryFile.toLowerCase()
        : currentFile === entryFile);

if (isDirectRun) {
    startServer();
}

export { app, startServer };
export default app;
