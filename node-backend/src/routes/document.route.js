import { Router } from "express";
import {
    uploadDocumentController,
    getDocumentsController,
    getDocumentByIdController,
    deleteDocumentController,
} from "../controllers/document.controller.js";
import { authenticateUser, requireAdmin } from "../middleware/auth.middleware.js";
import { uploadPdf } from "../middleware/upload.middleware.js";
import { AppError } from "../utils/AppError.js";

const router = Router();

// Helper middleware to handle multer errors cleanly with 400 status
const handleUploadPdf = (req, res, next) => {
    uploadPdf(req, res, (err) => {
        if (err) {
            return next(err instanceof AppError ? err : new AppError(err.message || "File upload error", 400));
        }
        next();
    });
};

// POST /api/documents - Admin only
router.post(
    "/",
    authenticateUser,
    requireAdmin,
    handleUploadPdf,
    uploadDocumentController
);

// GET /api/documents - Any authenticated user (admin or employee)
router.get("/", authenticateUser, getDocumentsController);

// GET /api/documents/:id - Any authenticated user (admin or employee)
router.get("/:id", authenticateUser, getDocumentByIdController);

// DELETE /api/documents/:id - Admin only
router.delete(
    "/:id",
    authenticateUser,
    requireAdmin,
    deleteDocumentController
);

export default router;
