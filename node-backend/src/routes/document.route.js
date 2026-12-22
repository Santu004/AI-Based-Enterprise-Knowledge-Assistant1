import { Router } from "express";
import {
    uploadDocumentController,
    getDocumentsController,
    getDocumentByIdController,
    downloadDocumentController,
    deleteDocumentController,
} from "../controllers/document.controller.js";
import { authenticateUser, requireAdmin } from "../middleware/auth.middleware.js";
import { uploadPdf } from "../middleware/upload.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
    documentIdParamsSchema,
    listDocumentsQuerySchema,
} from "../validators/document.validator.js";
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
router.get("/", authenticateUser, validate({ query: listDocumentsQuerySchema }), getDocumentsController);

// GET /api/documents/:id/download - Authenticated PDF proxy
router.get(
    "/:id/download",
    authenticateUser,
    validate({ params: documentIdParamsSchema }),
    downloadDocumentController
);

// GET /api/documents/:id - Any authenticated user (admin or employee)
router.get("/:id", authenticateUser, validate({ params: documentIdParamsSchema }), getDocumentByIdController);

// DELETE /api/documents/:id - Admin only
router.delete(
    "/:id",
    authenticateUser,
    requireAdmin,
    validate({ params: documentIdParamsSchema }),
    deleteDocumentController
);

export default router;
