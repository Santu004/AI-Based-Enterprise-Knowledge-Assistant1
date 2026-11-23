import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import mongoose from "mongoose";

import { envConfig } from "../src/config/envConfig.js";
import authRoutes from "../src/routes/auth.route.js";
import employeeRoutes from "../src/routes/employee.route.js";
import chatRoutes from "../src/routes/chat.route.js";
import documentRoutes from "../src/routes/document.route.js";
import { generateAccessToken } from "../src/utils/jwt.js";
import { cleanupStaleProcessingDocuments } from "../src/services/document.service.js";
import { createChat } from "../src/services/chat.service.js";

const app = express();
app.use(cors({ origin: envConfig.CLIENT_ORIGIN, credentials: true }));
app.use(cookieParser());
app.use(express.json());

app.get("/health", (req, res) => res.status(200).json({ status: "ok" }));
app.use("/api/auth", authRoutes);
app.use("/api/employees", employeeRoutes);
app.use("/api/chats", chatRoutes);
app.use("/api/documents", documentRoutes);

app.use((err, req, res, next) => {
    const status = err.statusCode || err.status || 500;
    res.status(status).json({
        success: false,
        message: err.message || "Internal server error",
    });
});

async function runTests() {
    console.log("--- Starting Phase 0 Verification Tests ---\n");

    const server = await new Promise((resolve) => {
        const s = app.listen(0, () => resolve(s));
    });
    const port = server.address().port;
    const baseUrl = `http://localhost:${port}`;

    let passed = 0;
    let failed = 0;

    const assert = (condition, testName) => {
        if (condition) {
            console.log(`[PASS] ${testName}`);
            passed++;
        } else {
            console.error(`[FAIL] ${testName}`);
            failed++;
        }
    };

    try {
        // 1. Health check
        const resHealth = await fetch(`${baseUrl}/health`);
        const jsonHealth = await resHealth.json();
        assert(resHealth.status === 200 && jsonHealth.status === "ok", "GET /health returns 200 { status: 'ok' }");

        // 2. CORS header check
        const resCors = await fetch(`${baseUrl}/health`, {
            headers: { Origin: "http://localhost:5173" }
        });
        const allowOrigin = resCors.headers.get("access-control-allow-origin");
        const allowCredentials = resCors.headers.get("access-control-allow-credentials");
        assert(allowOrigin === "http://localhost:5173" && allowCredentials === "true", "CORS headers are set correctly for CLIENT_ORIGIN");

        // 3. GET /api/auth/me without token -> 401
        const resMeNoToken = await fetch(`${baseUrl}/api/auth/me`);
        assert(resMeNoToken.status === 401, "GET /api/auth/me without token returns 401");

        // 4. POST /api/employees without token -> 401
        const resEmpNoToken = await fetch(`${baseUrl}/api/employees`, { method: "POST" });
        assert(resEmpNoToken.status === 401, "POST /api/employees without token returns 401");

        // 5. POST /api/employees with employee role -> 403 Forbidden
        const empToken = generateAccessToken({ userId: new mongoose.Types.ObjectId().toString(), role: "employee" });
        const resEmpWithEmpToken = await fetch(`${baseUrl}/api/employees`, {
            method: "POST",
            headers: {
                Cookie: `accessToken=${empToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ name: "Test", email: "test@company.com" })
        });
        assert(resEmpWithEmpToken.status === 403, "POST /api/employees with employee role returns 403 Forbidden");

        // 6. GET /api/documents without token -> 401
        const resDocsNoToken = await fetch(`${baseUrl}/api/documents`);
        assert(resDocsNoToken.status === 401, "GET /api/documents without token returns 401");

        // 7. POST /api/documents with employee role -> 403 Forbidden
        const resDocEmpToken = await fetch(`${baseUrl}/api/documents`, {
            method: "POST",
            headers: {
                Cookie: `accessToken=${empToken}`
            }
        });
        assert(resDocEmpToken.status === 403, "POST /api/documents with employee role returns 403 Forbidden");

        // 8. DELETE /api/documents/:id with invalid ID -> 400
        const adminToken = generateAccessToken({ userId: new mongoose.Types.ObjectId().toString(), role: "admin" });
        const resDocDeleteInvalid = await fetch(`${baseUrl}/api/documents/not-a-valid-id`, {
            method: "DELETE",
            headers: {
                Cookie: `accessToken=${adminToken}`
            }
        });
        const jsonDocDeleteInvalid = await resDocDeleteInvalid.json();
        assert(resDocDeleteInvalid.status === 400 && jsonDocDeleteInvalid.message === "Invalid document ID", "DELETE /api/documents/:id validates ObjectId (returns 400)");

        // 9. Chat creation with invalid/uncompleted documentId -> 400
        let chatErrorCaught = false;
        try {
            await createChat(new mongoose.Types.ObjectId().toString(), "Test Chat", "invalid-doc-id");
        } catch (err) {
            chatErrorCaught = err.statusCode === 400 && err.message === "Invalid document ID";
        }
        assert(chatErrorCaught, "createChat rejects invalid documentId with statusCode 400");

        // 10. Chat creation with nonexistent/uncompleted documentId -> 400
        let nonexistentDocError = false;
        try {
            await createChat(new mongoose.Types.ObjectId().toString(), "Test Chat", new mongoose.Types.ObjectId().toString());
        } catch (err) {
            nonexistentDocError = err.statusCode === 400 && err.message === "Document not found or not completed";
        }
        assert(nonexistentDocError, "createChat rejects non-completed documentId with statusCode 400");

        // 11. Stale documents cleanup function runs without error
        let cleanupSuccess = false;
        try {
            await cleanupStaleProcessingDocuments();
            cleanupSuccess = true;
        } catch (e) {
            console.error("Cleanup error:", e);
        }
        assert(cleanupSuccess, "cleanupStaleProcessingDocuments executes successfully");

        console.log(`\nTests finished: ${passed} passed, ${failed} failed.`);
    } finally {
        server.close();
        await mongoose.disconnect();
    }

    if (failed > 0) {
        process.exit(1);
    } else {
        process.exit(0);
    }
}

// Connect Mongo and run
import connectMongoDB from "../src/config/mongoDB.js";
connectMongoDB().then(() => runTests()).catch(err => {
    console.error("Test setup error:", err);
    process.exit(1);
});
