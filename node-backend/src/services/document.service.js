import crypto from "node:crypto";
import fs from "node:fs";
import axios from "axios";
import mongoose from "mongoose";

import { envConfig } from "../config/envConfig.js";
import Document from "../models/document.schema.js";
import { removeTempFile, validatePdfMagicBytes } from "../middleware/upload.middleware.js";
import { AppError } from "../utils/AppError.js";
import {
    uploadPdfToCloudinary,
    deleteFromCloudinary,
    deletePdfFromCloudinary,
    generateSignedPdfUrl,
    MAX_SIGNED_PDF_TTL_SECONDS,
} from "./cloudinary.service.js";
import { ingestDocument, deleteDocumentVectors } from "./ai.service.js";

const PDF_DOWNLOAD_TIMEOUT_MS = 30000;
const DOCUMENT_SELECT_ADMIN = "_id filename size status pages chunks error uploadedBy createdAt updatedAt";
const DOCUMENT_SELECT_EMPLOYEE = "_id filename size status pages chunks uploadedBy createdAt updatedAt";

export const STALE_PROCESSING_THRESHOLD_MS = 15 * 60 * 1000;
export const STALE_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

const isValidCompletedChunkCount = (chunks) =>
    typeof chunks === "number" && Number.isInteger(chunks) && chunks >= 1;

const ALLOWED_DOCUMENT_ERROR_CODES = new Set([
    "NO_USABLE_CONTENT",
    "INGEST_FAILED",
    "INGEST_TIMEOUT",
    "PROCESSING_TIMEOUT",
]);

export const normalizeDocumentErrorCode = (rawError) => {
    if (rawError === null || rawError === undefined || rawError === "") {
        return null;
    }
    const normalized = String(rawError).trim();
    return ALLOWED_DOCUMENT_ERROR_CODES.has(normalized) ? normalized : "INGEST_FAILED";
};

export const serializeDocument = (doc, { role } = {}) => {
    if (!doc) {
        return null;
    }

    const plain = typeof doc.toObject === "function" ? doc.toObject() : doc;
    const serialized = {
        _id: plain._id,
        filename: plain.filename,
        size: plain.size,
        status: plain.status,
        pages: plain.pages,
        chunks: plain.chunks,
        uploadedBy: plain.uploadedBy,
        createdAt: plain.createdAt,
        updatedAt: plain.updatedAt,
    };

    if (role === "admin") {
        serialized.error = normalizeDocumentErrorCode(plain.error);
    }

    return serialized;
};

export const sanitizeDownloadFilename = (rawFilename) => {
    const firstLine = String(rawFilename || "")
        .split(/[\r\n]/)[0]
        .replace(/[\0-\x1f\x7f]/g, "");
    const base = firstLine.split(/[\\/]/).pop() || "";
    const cleaned = base
        .replace(/["';]/g, "")
        .replace(/\.{2,}/g, ".")
        .replace(/[^A-Za-z0-9._ -]/g, "_")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "");

    if (!cleaned || cleaned.toLowerCase() === "pdf") {
        return "document.pdf";
    }

    const hasPdfExt = cleaned.toLowerCase().endsWith(".pdf");
    const stem = (hasPdfExt ? cleaned.slice(0, -4) : cleaned).trim().replace(/\.+$/, "");
    if (!stem) {
        return "document.pdf";
    }

    return `${stem.slice(0, 140)}.pdf`;
};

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

export const assertDocumentReadable = async ({ documentId, companyId }) => {
    assertValidCompanyId(companyId);

    if (
        documentId === undefined ||
        documentId === null ||
        (typeof documentId === "string" && !documentId.trim())
    ) {
        throw new AppError("Document not found", 404);
    }

    const normalizedId = typeof documentId === "string" ? documentId.trim() : String(documentId);
    if (!mongoose.isValidObjectId(normalizedId)) {
        throw new AppError("Document not found", 404);
    }

    const document = await Document.findOne({ _id: normalizedId, companyId });
    if (!document) {
        throw new AppError("Document not found", 404);
    }
    if (document.status !== "completed") {
        throw new AppError("Document is not ready for chat", 400);
    }
    return document;
};

const cleanupFailedDocumentVectors = async (documentId, companyId) => {
    if (!documentId || !companyId) {
        return;
    }
    try {
        await deleteDocumentVectors(String(documentId), String(companyId));
    } catch (cleanupError) {
        console.error("Failed document vector cleanup error:", {
            documentId: String(documentId),
            errorType: cleanupError?.name || "Error",
        });
    }
};

const DUPLICATE_FILENAME_MESSAGE =
    "A document with this filename already exists. Delete the existing file before uploading it again.";
const DUPLICATE_HASH_MESSAGE =
    "This exact PDF content has already been uploaded under another filename.";

const normalizeDocumentFilename = (rawFilename) =>
    String(rawFilename || "").trim().toLowerCase();

const computePdfSha256 = async (file) => {
    if (Buffer.isBuffer(file?.buffer)) {
        return crypto.createHash("sha256").update(file.buffer).digest("hex");
    }

    if (typeof file?.path === "string" && file.path) {
        return new Promise((resolve, reject) => {
            const hash = crypto.createHash("sha256");
            const stream = fs.createReadStream(file.path);
            stream.on("data", (chunk) => hash.update(chunk));
            stream.on("error", reject);
            stream.on("end", () => resolve(hash.digest("hex")));
        });
    }

    throw new AppError("Invalid PDF upload input", 400);
};

const getDuplicateKeyConflictMessage = (error) => {
    const keyPattern = error?.keyPattern || {};
    const keyValue = error?.keyValue || {};
    const message = String(error?.message || "");

    if (
        "normalizedFilename" in keyPattern ||
        "normalizedFilename" in keyValue ||
        message.includes("normalizedFilename")
    ) {
        return DUPLICATE_FILENAME_MESSAGE;
    }

    if (
        "fileHash" in keyPattern ||
        "fileHash" in keyValue ||
        message.includes("fileHash")
    ) {
        return DUPLICATE_HASH_MESSAGE;
    }

    return "A document with this filename or PDF content already exists.";
};

export const createDocumentAndStartIngestion = async ({ file, userId, companyId, requestId = null }) => {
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

    const normalizedFilename = normalizeDocumentFilename(file.originalname);
    let fileHash;
    let uploadResult;
    try {
        await validatePdfMagicBytes(file);
        fileHash = await computePdfSha256(file);

        const existingDuplicate = await Document.findOne({
            companyId,
            status: { $in: ["processing", "completed"] },
            $or: [{ normalizedFilename }, { fileHash }],
        });
        if (existingDuplicate) {
            if (existingDuplicate.normalizedFilename === normalizedFilename) {
                throw new AppError(DUPLICATE_FILENAME_MESSAGE, 409);
            }
            throw new AppError(DUPLICATE_HASH_MESSAGE, 409);
        }

        uploadResult = await uploadPdfToCloudinary(file.path ?? file.buffer);
    } finally {
        await removeTempFile(file.path);
    }

    let document;
    try {
        document = await Document.create({
            companyId,
            filename: file.originalname,
            normalizedFilename,
            fileHash,
            publicId: uploadResult.public_id,
            size: file.size || 0,
            status: "processing",
            pages: 0,
            chunks: 0,
            error: null,
            uploadedBy: userId,
        });
    } catch (createError) {
        if (uploadResult?.public_id) {
            try {
                await deletePdfFromCloudinary(uploadResult.public_id);
            } catch (cleanupError) {
                console.error("Orphan Cloudinary cleanup failed after Document.create error:", cleanupError?.name || "Error");
            }
        }
        if (createError?.code === 11000) {
            throw new AppError(getDuplicateKeyConflictMessage(createError), 409);
        }
        throw createError;
    }

    const baseInternalUrl = envConfig.BACKEND_INTERNAL_URL.replace(/\/+$/, "");
    const callbackUrl = `${baseInternalUrl}/api/internal/documents/${document._id}/status`;

    try {
        const signedFileUrl = generateSignedPdfUrl(
            document.publicId,
            MAX_SIGNED_PDF_TTL_SECONDS
        );
        const ingestResult = await ingestDocument({
            document_id: document._id.toString(),
            company_id: String(companyId),
            filename: document.filename,
            file_url: signedFileUrl,
            callback_url: callbackUrl,
            requestId,
        });

        if (ingestResult.status === 202) {
            return {
                statusCode: 202,
                document: serializeDocument(document, { role: "admin" }),
            };
        }

        const pages = Number(ingestResult.data?.pages) || 0;
        const rawChunks = ingestResult.data?.chunks;
        if (!isValidCompletedChunkCount(rawChunks)) {
            await Document.findOneAndUpdate(
                { _id: document._id, companyId },
                {
                    status: "failed",
                    error: "NO_USABLE_CONTENT",
                }
            );
            throw new AppError("Document uploaded, but contained no usable content", 422);
        }

        const completedDocument = await Document.findOneAndUpdate(
            { _id: document._id, companyId },
            {
                status: "completed",
                pages,
                chunks: rawChunks,
                error: null,
            },
            { new: true }
        );

        return {
            statusCode: 201,
            document: serializeDocument(completedDocument, { role: "admin" }),
        };
    } catch (aiError) {
        if (aiError instanceof AppError && aiError.statusCode === 422) {
            throw aiError;
        }
        console.error("AI ingestion request failed:", {
            documentId: document._id.toString(),
            statusCode: aiError?.statusCode || aiError?.response?.status || null,
            errorType: aiError?.name || "Error",
        });
        const errorCode =
            aiError?.statusCode === 504 || aiError?.response?.status === 504
                ? "INGEST_TIMEOUT"
                : "INGEST_FAILED";

        await Document.findOneAndUpdate(
            { _id: document._id, companyId },
            {
                status: "failed",
                error: errorCode,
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
        ? DOCUMENT_SELECT_ADMIN
        : DOCUMENT_SELECT_EMPLOYEE;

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
        documents: documents.map((doc) => serializeDocument(doc, { role })),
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
        ? DOCUMENT_SELECT_ADMIN
        : DOCUMENT_SELECT_EMPLOYEE;

    const document = await Document.findOne(filter)
        .select(selectFields)
        .populate("uploadedBy", "name email role")
        .lean();

    if (!document) {
        throw new AppError("Document not found", 404);
    }

    return serializeDocument(document, { role });
};

export const getDocumentDownloadStream = async ({ documentId, role, companyId }) => {
    assertValidCompanyId(companyId);

    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const document = await Document.findOne({ _id: documentId, companyId })
        .select("_id companyId filename publicId status")
        .lean();

    if (!document) {
        throw new AppError("Document not found", 404);
    }

    if (role !== "admin" && document.status !== "completed") {
        throw new AppError("Document is not available for download", 403);
    }

    if (!document.publicId) {
        throw new AppError("Document file is unavailable", 404);
    }

    const signedUrl = generateSignedPdfUrl(
        document.publicId,
        MAX_SIGNED_PDF_TTL_SECONDS
    );

    try {
        const response = await axios.get(signedUrl, {
            responseType: "stream",
            timeout: PDF_DOWNLOAD_TIMEOUT_MS,
            maxRedirects: 0,
            validateStatus: (statusCode) => statusCode === 200,
        });

        return {
            stream: response.data,
            filename: sanitizeDownloadFilename(document.filename),
        };
    } catch (error) {
        console.error("Document proxy download failed:", {
            documentId: String(documentId),
            statusCode: error?.response?.status || null,
            errorType: error?.name || "Error",
        });

        if (
            error?.code === "ECONNABORTED" ||
            error?.code === "ETIMEDOUT"
        ) {
            throw new AppError("Document download timed out", 504);
        }

        throw new AppError("Failed to download document", 502);
    }
};

export const deleteDocument = async ({ documentId, companyId, requestId = null }) => {
    assertValidCompanyId(companyId);

    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        throw new AppError("Invalid document ID", 400);
    }

    const document = await Document.findOne({ _id: documentId, companyId });
    if (!document) {
        throw new AppError("Document not found", 404);
    }

    if (document.status === "processing") {
        throw new AppError("Document is still processing", 409);
    }

    // 1. Delete vectors through AI service first (scoped to owned document's companyId)
    try {
        await deleteDocumentVectors(documentId, document.companyId, { requestId });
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

    if (status === "completed") {
        if (!isValidCompletedChunkCount(chunks)) {
            throw new AppError("Completed document must have at least 1 chunk", 400);
        }
    }

    if (chunks !== undefined) {
        const parsedChunks = Number(chunks);
        if (!Number.isFinite(parsedChunks) || parsedChunks < 0) {
            throw new AppError("Invalid chunks count", 400);
        }
        updateFields.chunks = parsedChunks;
    }

    if (error !== undefined) {
        updateFields.error = normalizeDocumentErrorCode(error);
    } else if (status === "completed") {
        updateFields.error = null;
    }

    const updatedDocument = await Document.findOneAndUpdate(
        { _id: documentId, status: "processing" },
        updateFields,
        { new: true, runValidators: true }
    );

    if (updatedDocument) {
        if (updatedDocument.status === "failed") {
            await cleanupFailedDocumentVectors(updatedDocument._id, updatedDocument.companyId);
        }
        return serializeDocument(updatedDocument, { role: "admin" });
    }

    const existingDocument = await Document.findById(documentId);
    if (!existingDocument) {
        throw new AppError("Document not found", 404);
    }

    // Idempotent replay or late conflicting callback: do not mutate state
    return serializeDocument(existingDocument, { role: "admin" });
};

export const cleanupStaleProcessingDocuments = async (now = Date.now()) => {
    const cutoff = new Date(now - STALE_PROCESSING_THRESHOLD_MS);
    const staleFilter = {
        status: "processing",
        updatedAt: { $lt: cutoff },
    };
    const candidates = await Document.find(staleFilter).select("_id companyId").lean();

    let cleanedCount = 0;
    for (const candidate of candidates) {
        const updated = await Document.findOneAndUpdate(
            {
                _id: candidate._id,
                status: "processing",
                updatedAt: { $lt: cutoff },
            },
            {
                status: "failed",
                error: "PROCESSING_TIMEOUT",
            },
            { new: true }
        );
        if (updated) {
            cleanedCount += 1;
            await cleanupFailedDocumentVectors(updated._id, updated.companyId);
        }
    }

    if (cleanedCount > 0) {
        console.log(`Cleaned up ${cleanedCount} stale processing documents.`);
    }
};

export const startStaleProcessingCleanupTimer = ({
    intervalMs = STALE_CLEANUP_INTERVAL_MS,
    cleanupFn = cleanupStaleProcessingDocuments,
} = {}) => {
    const timer = setInterval(() => {
        Promise.resolve(cleanupFn()).catch((error) => {
            console.error("Stale processing cleanup failed:", error?.name || "Error");
        });
    }, intervalMs);

    if (typeof timer.unref === "function") {
        timer.unref();
    }

    return timer;
};
