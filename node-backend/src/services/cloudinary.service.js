import cloudinary from "../config/cloudinary.js";
import { AppError } from "../utils/AppError.js";

export const MAX_SIGNED_PDF_TTL_SECONDS = 600;

export const uploadPdfToCloudinary = async (fileInput) => {
    const uploadOptions = {
        resource_type: "raw",
        type: "authenticated",
        folder: "knowledge-documents",
    };

    let result;

    if (typeof fileInput === "string") {
        result = await cloudinary.uploader.upload(fileInput, uploadOptions);
    } else if (Buffer.isBuffer(fileInput)) {
        result = await new Promise((resolve, reject) => {
            const uploadStream = cloudinary.uploader.upload_stream(
                uploadOptions,
                (error, uploadResult) => {
                    if (error) {
                        console.error("Cloudinary PDF upload error:", error?.name || "Error");
                        reject(error);
                        return;
                    }
                    resolve(uploadResult);
                }
            );

            uploadStream.end(fileInput);
        });
    } else {
        throw new AppError("Invalid PDF upload input", 400);
    }

    if (!result?.public_id) {
        throw new AppError("Failed to upload PDF file", 502);
    }

    return {
        public_id: result.public_id,
    };
};

export const generateSignedPdfUrl = (
    publicId,
    ttlSeconds = MAX_SIGNED_PDF_TTL_SECONDS
) => {
    if (typeof publicId !== "string" || !publicId.trim()) {
        throw new AppError("Document file is unavailable", 404);
    }

    if (
        typeof ttlSeconds !== "number" ||
        !Number.isFinite(ttlSeconds) ||
        !Number.isInteger(ttlSeconds) ||
        ttlSeconds < 1 ||
        ttlSeconds > MAX_SIGNED_PDF_TTL_SECONDS
    ) {
        throw new AppError(
            `Signed URL TTL must be an integer between 1 and ${MAX_SIGNED_PDF_TTL_SECONDS} seconds`,
            400
        );
    }

    const expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;

    return cloudinary.utils.private_download_url(publicId.trim(), "pdf", {
        resource_type: "raw",
        type: "authenticated",
        expires_at: expiresAt,
    });
};

export const deleteFromCloudinary = async (
    publicId,
    resourceType = "raw",
    type = "authenticated"
) => {
    if (!publicId) return null;

    const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
        type,
    });

    if (result.result !== "ok" && result.result !== "not found") {
        throw new AppError("Failed to delete file from Cloudinary", 502);
    }

    return result;
};

export const deletePdfFromCloudinary = (publicId) =>
    deleteFromCloudinary(publicId, "raw", "authenticated");
