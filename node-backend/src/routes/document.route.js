import { Router } from "express";
import {
    uploadDocumentController,
    getDocumentsController,
    deleteDocumentController,
} from "../controllers/document.controller.js";
import { authenticateUser } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { uploadPdf } from "../middleware/upload.middleware.js";

const router = Router();

// Helper middleware to handle multer errors cleanly with 400 status
const handleUploadPdf = (req, res, next) => {
    uploadPdf(req, res, (err) => {
        if (err) {
            return res.status(400).json({
                success: false,
                message: err.message || "File upload error",
            });
        }
        next();
    });
};

// POST /api/documents - Admin only
router.post(
    "/",
    authenticateUser,
    requireRole("admin"),
    handleUploadPdf,
    uploadDocumentController
);

// GET /api/documents - Any authenticated user (admin or employee)
router.get("/", authenticateUser, getDocumentsController);

// DELETE /api/documents/:id - Admin only
router.delete(
    "/:id",
    authenticateUser,
    requireRole("admin"),
    deleteDocumentController
);

export default router;
