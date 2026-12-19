import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";

import { AppError } from "../utils/AppError.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsDir = path.resolve(__dirname, "../uploads");

const memoryStorage = multer.memoryStorage();

const pdfDiskStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        fs.mkdirSync(uploadsDir, { recursive: true });
        cb(null, uploadsDir);
    },
    filename: (req, file, cb) => {
        cb(null, `${crypto.randomUUID()}.pdf`);
    },
});

const excelFileFilter = (req, file, cb) => {
    const allowedExtensions = [".xlsx", ".xls"];
    const extension = path.extname(file.originalname || "").toLowerCase();

    if (allowedExtensions.includes(extension)) {
        cb(null, true);
    } else {
        cb(new AppError("Only Excel files are allowed", 400));
    }
};

export const uploadExcel = multer({
    storage: memoryStorage,
    fileFilter: excelFileFilter,
}).single("file");

const pdfFileFilter = (req, file, cb) => {
    const extension = path.extname(file.originalname || "").toLowerCase();

    if (extension === ".pdf" && file.mimetype === "application/pdf") {
        cb(null, true);
    } else {
        cb(new AppError("Only PDF files are allowed", 400));
    }
};

export const uploadPdf = multer({
    storage: pdfDiskStorage,
    fileFilter: pdfFileFilter,
    limits: {
        fileSize: 20 * 1024 * 1024, // 20 MB limit
    },
}).single("file");

export const removeTempFile = async (filePath) => {
    if (!filePath) return;

    try {
        await fs.promises.unlink(filePath);
    } catch (error) {
        if (error.code !== "ENOENT") {
            console.warn(`Failed to remove temporary upload ${filePath}:`, error.message);
        }
    }
};

export const validatePdfMagicBytes = async (file) => {
    if (!file) {
        throw new AppError("PDF file is required", 400);
    }

    let header;
    if (Buffer.isBuffer(file.buffer)) {
        header = file.buffer.subarray(0, 5);
    } else if (file.path) {
        const handle = await fs.promises.open(file.path, "r");
        try {
            const buffer = Buffer.alloc(5);
            const { bytesRead } = await handle.read(buffer, 0, 5, 0);
            header = buffer.subarray(0, bytesRead);
        } finally {
            await handle.close();
        }
    } else {
        throw new AppError("Invalid PDF file", 400);
    }

    if (header.toString("ascii") !== "%PDF-") {
        await removeTempFile(file.path);
        throw new AppError("Invalid PDF file", 400);
    }
};
