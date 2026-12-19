import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";

import connectMongoDB from "./config/mongoDB.js";
import { connectRedis } from "./config/redisDB.js";
import { envConfig } from "./config/envConfig.js";

import authRoutes from "./routes/auth.route.js";
import employeeRoutes from "./routes/employee.route.js";
import chatRoutes from "./routes/chat.route.js";
import documentRoutes from "./routes/document.route.js";
import internalRoutes from "./routes/internal.route.js";
import { cleanupStaleProcessingDocuments } from "./services/document.service.js";

const app = express();
const allowList = envConfig.CORS_ORIGIN;

app.set("trust proxy", Number(envConfig.TRUST_PROXY_HOPS) || 0);
app.use(helmet());
app.use(cors({
    origin: allowList,
    credentials: true,
}));

app.use(cookieParser());
app.use(express.json());

// Health check endpoint
app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok" });
});

app.use("/api/auth", authRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/chats", chatRoutes);
app.use("/api/documents", documentRoutes);
app.use("/api/internal", internalRoutes);

// Global error handler
app.use((err, req, res, next) => {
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

const startServer = async () => {
    try {
        await connectMongoDB();
        await connectRedis();
        await cleanupStaleProcessingDocuments();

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
