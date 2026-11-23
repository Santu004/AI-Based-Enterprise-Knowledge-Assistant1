import cloudinary from "../config/cloudinary.js";

export const uploadExcelToCloudinary = async (fileBuffer) => {
    const result = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            {
                resource_type: "raw",
                folder: "employee-imports",
            },
            (error, result) => {
                if (error) {
                    console.error("CLOUDINARY ERROR:");
                    console.error(error);
                    reject(error);
                    return;
                }

                console.log("CLOUDINARY SUCCESS:");
                console.log(result);

                resolve(result);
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
    const result = await cloudinary.uploader.destroy(
        publicId,
        {
            resource_type: "raw",
        }
    );

    console.log("CLOUDINARY DELETE RESULT:");
    console.log(result);

    if (result.result !== "ok") {
        throw new Error(
            "Failed to delete Excel file from Cloudinary"
        );
    }

    return result;
};

export const uploadPdfToCloudinary = async (fileBuffer) => {
    const result = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
            {
                resource_type: "raw",
                folder: "knowledge-documents",
            },
            (error, result) => {
                if (error) {
                    console.error("CLOUDINARY PDF UPLOAD ERROR:");
                    console.error(error);
                    reject(error);
                    return;
                }

                console.log("CLOUDINARY PDF UPLOAD SUCCESS:");
                console.log(result);

                resolve(result);
            }
        );

        uploadStream.end(fileBuffer);
    });

    return {
        url: result.secure_url,
        publicId: result.public_id,
    };
};

export const deletePdfFromCloudinary = async (publicId) => {
    if (!publicId) return;

    const result = await cloudinary.uploader.destroy(
        publicId,
        {
            resource_type: "raw",
        }
    );

    console.log("CLOUDINARY PDF DELETE RESULT:");
    console.log(result);

    if (result.result !== "ok" && result.result !== "not found") {
        throw new Error(
            "Failed to delete PDF file from Cloudinary"
        );
    }

    return result;
};
