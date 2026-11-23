import {
    createDocumentAndStartIngestion,
    getDocuments,
    deleteDocument,
} from "../services/document.service.js";

export const uploadDocumentController = async (req, res, next) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: "PDF file is required",
            });
        }

        const document = await createDocumentAndStartIngestion({
            file: req.file,
            userId: req.user.userId,
        });

        return res.status(202).json({
            success: true,
            document,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }
        next(error);
    }
};

export const getDocumentsController = async (req, res, next) => {
    try {
        const documents = await getDocuments({
            role: req.user.role,
        });

        return res.status(200).json({
            success: true,
            documents,
        });
    } catch (error) {
        next(error);
    }
};

export const deleteDocumentController = async (req, res, next) => {
    try {
        const result = await deleteDocument({
            documentId: req.params.id,
        });

        return res.status(200).json({
            success: true,
            message: result.message,
        });
    } catch (error) {
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message,
            });
        }
        next(error);
    }
};
