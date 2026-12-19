import mongoose from "mongoose";

import { envConfig } from "../config/envConfig.js";
import Document from "../models/document.schema.js";
import { removeTempFile, validatePdfMagicBytes } from "../middleware/upload.middleware.js";
import { AppError } from "../utils/AppError.js";
import { uploadPdfToCloudinary, deleteFromCloudinary } from "./cloudinary.service.js";
import { ingestDocument, deleteDocumentVectors } from "./ai.service.js";

const parsePositiveInt = (rawValue, defaultValue, maxValue, fieldName) => {
    if (rawValue === undefined || rawValue === null || rawValue === "") {
        return defaultValue;
    }

    const parsed = Number(rawValue);
    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new AppError(`Invalid ${fieldName} parameter`, 400);
    }

    return maxValue ? Math.min(parsed, maxValue) : parsed;
};

const assertValidCompanyId = (companyId) => {
    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        throw new AppError("Invalid company ID", 400);
    }
};

export const createDocumentAndStartIngestion = async ({ file, userId, companyId }) => {
    if (!file) {
        throw new AppError("PDF file is required", 400);
    }

    if (!userId || !mongoose.isValidObjectId(userId)) {
        await removeTempFile(file.path);
        throw new AppError("Invalid admin user ID", 400);
    }

    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        await removeTempFile(file.path);
        throw new AppError("Invalid company ID", 400);
    }

    let uploadResult;
    try {
        await validatePdfMagicBytes(file);
        uploadResult = await uploadPdfToCloudinary(file.path ?? file.buffer);
    } finally {
        await removeTempFile(file.path);
    }

    const document = await Document.create({
        companyId,
        filename: file.originalname,
        fileUrl: uploadResult.secure_url,
        publicId: uploadResult.public_id,
        size: file.size || 0,
        status: "processing",
        pages: 0,
        chunks: 0,
        error: null,
        uploadedBy: userId,
    });

    const baseInternalUrl = envConfig.BACKEND_INTERNAL_URL.replace(/\/+$/, "");
    const callbackUrl = `${baseInternalUrl}/api/internal/documents/${document._id}/status`;

    try {
        const ingestResult = await ingestDocument({
            document_id: document._id.toString(),
            company_id: String(companyId),
            filename: document.filename,
            file_url: document.fileUrl,
            callback_url: callbackUrl,
        });

        if (ingestResult.status === 202) {
            return {
                statusCode: 202,
                document,
            };
        }

        const pages = Number(ingestResult.data?.pages) || 0;
        const chunks = Number(ingestResult.data?.chunks) || 0;

        const completedDocument = await Document.findOneAndUpdate(
            { _id: document._id, companyId },
            {
                status: "completed",
                pages,
                chunks,
                error: null,
            },
            { new: true }
        );

        return {
            statusCode: 201,
            document: completedDocument,
        };
    } catch (aiError) {
        const rawMessage = aiError?.response?.data?.detail || aiError?.message || "Failed to ingest document";
        const cleanError = String(rawMessage).slice(0, 500);

        await Document.findOneAndUpdate(
            { _id: document._id, companyId },
            {
                status: "failed",
                error: cleanError,
            }
        );

        throw new AppError("Document uploaded, but AI ingestion failed", 502);
    }
};

export const getDocuments = async ({ role, companyId, limit, page } = {}) => {
    assertValidCompanyId(companyId);

    const parsedLimit = parsePositiveInt(limit, 20, 100, "limit");
    const parsedPage = parsePositiveInt(page, 1, null, "page");

    const filter = role === "admin"
        ? { companyId }
        : { companyId, status: "completed" };
    const selectFields = role === "admin"
        ? "_id companyId filename fileUrl publicId size status pages chunks error uploadedBy createdAt updatedAt"
        : "_id companyId filename fileUrl size status pages chunks uploadedBy createdAt updatedAt";

    const [documents, total] = await Promise.all([
        Document.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((parsedPage - 1) * parsedLimit)
            .limit(parsedLimit)
            .select(selectFields)
            .populate("uploadedBy", "name email role")
            .lean(),
        Document.countDocuments(filter),
    ]);

    return {
        documents,
        pagination: {
            page: parsedPage,
            limit: parsedLimit,
            total,
            totalPages: Math.ceil(total / parsedLimit) || 1,
        },
    };
};

export const getDocumentById = async ({ documentId, role, companyId }) => {
    assertValidCompanyId(companyId);

    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const filter = role === "admin"
        ? { _id: documentId, companyId }
        : { _id: documentId, companyId, status: "completed" };

    const selectFields = role === "admin"
        ? "_id companyId filename fileUrl publicId size status pages chunks error uploadedBy createdAt updatedAt"
        : "_id companyId filename fileUrl size status pages chunks uploadedBy createdAt updatedAt";

    const document = await Document.findOne(filter)
        .select(selectFields)
        .populate("uploadedBy", "name email role")
        .lean();

    if (!document) {
        throw new AppError("Document not found", 404);
    }

    return document;
};

export const deleteDocument = async ({ documentId, companyId }) => {
    assertValidCompanyId(companyId);

    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const document = await Document.findOne({ _id: documentId, companyId });
    if (!document) {
        throw new AppError("Document not found", 404);
    }

    // 1. Delete vectors through AI service first
    try {
        await deleteDocumentVectors(documentId);
    } catch (aiError) {
        console.error("AI service vector deletion failed:", aiError.message);
        throw new AppError("Failed to delete document vectors from AI service", 502);
    }

    // 2. Delete Cloudinary file
    if (document.publicId) {
        await deleteFromCloudinary(document.publicId);
    }

    // 3. Delete Mongo record
    await Document.findOneAndDelete({ _id: documentId, companyId });

    return { message: "Document deleted successfully" };
};

export const updateDocumentStatus = async ({
    documentId,
    status,
    pages,
    chunks,
    error,
}) => {
    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const allowedStatuses = ["processing", "completed", "failed"];
    if (typeof status !== "string" || !allowedStatuses.includes(status)) {
        throw new AppError("Invalid document status", 400);
    }

    const updateFields = { status };

    if (pages !== undefined) {
        const parsedPages = Number(pages);
        if (!Number.isFinite(parsedPages) || parsedPages < 0) {
            throw new AppError("Invalid pages count", 400);
        }
        updateFields.pages = parsedPages;
    }

    if (chunks !== undefined) {
        const parsedChunks = Number(chunks);
        if (!Number.isFinite(parsedChunks) || parsedChunks < 0) {
            throw new AppError("Invalid chunks count", 400);
        }
        updateFields.chunks = parsedChunks;
    }

    if (error !== undefined) {
        updateFields.error = error === null ? null : String(error).slice(0, 500);
    } else if (status === "completed") {
        updateFields.error = null;
    }

    const document = await Document.findByIdAndUpdate(
        documentId,
        updateFields,
        { new: true, runValidators: true }
    );

    if (!document) {
        throw new AppError("Document not found", 404);
    }

    return document;
};

export const cleanupStaleProcessingDocuments = async () => {
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    const result = await Document.updateMany(
        {
            status: "processing",
            createdAt: { $lt: fifteenMinutesAgo },
        },
        {
            status: "failed",
            error: "Processing timed out or server restarted",
        }
    );

    if (result.modifiedCount > 0) {
        console.log(`Cleaned up ${result.modifiedCount} stale processing documents.`);
    }
};
