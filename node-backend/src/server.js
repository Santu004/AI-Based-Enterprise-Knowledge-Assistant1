import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";

import connectMongoDB from "./config/mongoDB.js";
import { connectRedis } from "./config/redisDB.js";
import { envConfig } from "./config/envConfig.js";

import authRoutes from "./routes/auth.route.js";
import employeeRoutes from "./routes/employee.route.js";
import chatRoutes from "./routes/chat.route.js";
import documentRoutes from "./routes/document.route.js";
import { cleanupStaleProcessingDocuments } from "./services/document.service.js";

const app = express();

app.use(cors({
    origin: envConfig.CLIENT_ORIGIN,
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

// Global error handler
app.use((err, req, res, next) => {
    console.error(err);

    const status = err.statusCode || err.status || 500;
    res.status(status).json({
        success: false,
        message: err.message || "Internal server error",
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

startServer();
