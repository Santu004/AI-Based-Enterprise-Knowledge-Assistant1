import cloudinary from "../config/cloudinary.js";
import { AppError } from "../utils/AppError.js";

export const uploadExcelToCloudinary = async (fileBuffer) => {
    const result = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            {
                resource_type: "raw",
                folder: "employee-imports",
            },
            (error, uploadResult) => {
                if (error) {
                    console.error("Cloudinary Excel upload error:", error.message);
                    reject(error);
                    return;
                }
                resolve(uploadResult);
            }
        );

        uploadStream.end(fileBuffer);
    });

    return {
        url: result.secure_url,
        publicId: result.public_id,
    };
};

export const deleteExcelFromCloudinary = async (publicId) => {
    return deleteFromCloudinary(publicId, "raw");
};

export const uploadPdfToCloudinary = async (fileInput) => {
    let result;

    if (typeof fileInput === "string") {
        result = await cloudinary.uploader.upload(fileInput, {
            resource_type: "raw",
            folder: "knowledge-documents",
        });
    } else if (Buffer.isBuffer(fileInput)) {
        result = await new Promise((resolve, reject) => {
            const uploadStream = cloudinary.uploader.upload_stream(
                {
                    resource_type: "raw",
                    folder: "knowledge-documents",
                },
                (error, uploadResult) => {
                    if (error) {
                        console.error("Cloudinary PDF upload error:", error.message);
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

    return {
        secure_url: result.secure_url,
        public_id: result.public_id,
    };
};

export const deleteFromCloudinary = async (publicId, resourceType = "raw") => {
    if (!publicId) return null;

    const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
    });

    if (result.result !== "ok" && result.result !== "not found") {
        throw new AppError("Failed to delete file from Cloudinary", 502);
    }

    return result;
};

export const deletePdfFromCloudinary = deleteFromCloudinary;
