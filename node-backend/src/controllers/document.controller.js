import { AppError } from "../utils/AppError.js";
import {
    createDocumentAndStartIngestion,
    getDocuments,
    getDocumentById,
    getDocumentDownloadStream,
    deleteDocument,
    updateDocumentStatus,
} from "../services/document.service.js";

export const uploadDocumentController = async (req, res, next) => {
    try {
        if (!req.file) {
            throw new AppError("PDF file is required", 400);
        }

        const result = await createDocumentAndStartIngestion({
            file: req.file,
            userId: req.user.userId,
            companyId: req.user.companyId,
            requestId: req.requestId,
        });

        return res.status(result.statusCode).json({
            success: true,
            document: result.document,
        });
    } catch (error) {
        next(error);
    }
};

export const getDocumentsController = async (req, res, next) => {
    try {
        const result = await getDocuments({
            role: req.user.role,
            companyId: req.user.companyId,
            limit: req.query.limit,
            page: req.query.page,
        });

        return res.status(200).json({
            success: true,
            documents: result.documents,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

export const getDocumentByIdController = async (req, res, next) => {
    try {
        const document = await getDocumentById({
            documentId: req.params.id,
            role: req.user.role,
            companyId: req.user.companyId,
        });

        return res.status(200).json({
            success: true,
            document,
        });
    } catch (error) {
        next(error);
    }
};

export const downloadDocumentController = async (req, res, next) => {
    try {
        const { stream, filename } = await getDocumentDownloadStream({
            documentId: req.params.id,
            role: req.user.role,
            companyId: req.user.companyId,
        });

        res.setHeader("Cache-Control", "private, no-store");
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
        res.setHeader("X-Content-Type-Options", "nosniff");

        const cleanupStream = () => {
            if (!res.writableEnded && typeof stream?.destroy === "function") {
                stream.destroy();
            }
        };
        res.on("close", cleanupStream);

        stream.on("error", (streamErr) => {
            console.error("Document stream error:", {
                documentId: req.params.id,
                errorType: streamErr?.name || "Error",
            });
            res.off("close", cleanupStream);
            if (!res.headersSent) {
                return next(new AppError("Failed to download document", 502));
            }
            if (!res.writableEnded) {
                res.destroy();
            }
        });

        stream.pipe(res);
    } catch (error) {
        next(error);
    }
};

export const deleteDocumentController = async (req, res, next) => {
    try {
        const result = await deleteDocument({
            documentId: req.params.id,
            companyId: req.user.companyId,
            requestId: req.requestId,
        });

        return res.status(200).json({
            success: true,
            message: result.message,
        });
    } catch (error) {
        next(error);
    }
};

export const updateDocumentStatusController = async (req, res, next) => {
    try {
        const { status, pages, chunks, error } = req.body || {};
        const document = await updateDocumentStatus({
            documentId: req.params.id,
            status,
            pages,
            chunks,
            error,
        });

        return res.status(200).json({
            success: true,
            document,
        });
    } catch (error) {
        next(error);
    }
};
