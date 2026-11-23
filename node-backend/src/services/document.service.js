import mongoose from "mongoose";
import Document from "../models/document.schema.js";
import { uploadPdfToCloudinary, deletePdfFromCloudinary } from "./cloudinary.service.js";
import { ingestDocument, deleteDocumentVectors } from "./ai.service.js";

export const createDocumentAndStartIngestion = async ({ file, userId }) => {
    if (!file) {
        const error = new Error("File is required");
        error.statusCode = 400;
        throw error;
    }

    if (!userId || !mongoose.isValidObjectId(userId)) {
        const error = new Error("Invalid admin user ID");
        error.statusCode = 400;
        throw error;
    }

    // Upload to Cloudinary
    const uploadResult = await uploadPdfToCloudinary(file.buffer);

    // Create Document record in Mongo as processing
    const document = await Document.create({
        filename: file.originalname,
        cloudinaryUrl: uploadResult.url,
        cloudinaryPublicId: uploadResult.publicId,
        uploadedBy: userId,
        status: "processing",
    });

    // Run ingestion in background (unawaited)
    (async () => {
        try {
            console.log(`Starting background ingestion for document ${document._id}...`);
            await ingestDocument({
                fileUrl: uploadResult.url,
                documentId: document._id.toString(),
                filename: file.originalname,
            });

            await Document.findByIdAndUpdate(document._id, {
                status: "completed",
                errorMessage: null,
            });
            console.log(`Document ${document._id} (${file.originalname}) completed ingestion.`);
        } catch (error) {
            console.error(`Document ${document._id} ingestion error:`, error.message);
            await Document.findByIdAndUpdate(document._id, {
                status: "failed",
                errorMessage: error.message || "Failed to ingest document",
            });
        }
    })();

    return document;
};

export const getDocuments = async ({ role }) => {
    if (role === "admin") {
        const documents = await Document.find()
            .sort({ createdAt: -1 })
            .select("_id filename status cloudinaryUrl errorMessage createdAt")
            .lean();
        return documents;
    }

    // Employees only see completed documents and no errorMessage
    const documents = await Document.find({ status: "completed" })
        .sort({ createdAt: -1 })
        .select("_id filename status cloudinaryUrl createdAt")
        .lean();
    return documents;
};

export const deleteDocument = async ({ documentId }) => {
    if (!documentId || !mongoose.isValidObjectId(documentId)) {
        const error = new Error("Invalid document ID");
        error.statusCode = 400;
        throw error;
    }

    const document = await Document.findById(documentId);
    if (!document) {
        const error = new Error("Document not found");
        error.statusCode = 404;
        throw error;
    }

    // 1. Delete vectors through AI service first
    try {
        await deleteDocumentVectors(documentId);
    } catch (aiError) {
        console.error("AI service vector deletion failed:", aiError.message);
        const error = new Error("Failed to delete document vectors from AI service");
        error.statusCode = 502;
        throw error;
    }

    // 2. Delete Cloudinary file
    if (document.cloudinaryPublicId) {
        try {
            await deletePdfFromCloudinary(document.cloudinaryPublicId);
        } catch (cloudErr) {
            console.error("Cloudinary file deletion warning:", cloudErr.message);
        }
    }

    // 3. Delete Mongo record
    await Document.findByIdAndDelete(documentId);

    return { message: "Document deleted successfully" };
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
            errorMessage: "Processing timed out or server restarted",
        }
    );

    if (result.modifiedCount > 0) {
        console.log(`Cleaned up ${result.modifiedCount} stale processing documents.`);
    }
};
