import multer from "multer";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
    const allowedExtensions = [".xlsx", ".xls"];

    const extension = file.originalname
        .toLowerCase()
        .slice(file.originalname.lastIndexOf("."));

    if (allowedExtensions.includes(extension)) {
        cb(null, true);
    } else {
        cb(new Error("Only Excel files are allowed"));
    }
};

export const uploadExcel = multer({
    storage,
    fileFilter,
}).single("file");

const pdfFileFilter = (req, file, cb) => {
    const extension = file.originalname
        .toLowerCase()
        .slice(file.originalname.lastIndexOf("."));

    if (extension === ".pdf" && (file.mimetype === "application/pdf" || file.mimetype === "application/octet-stream")) {
        cb(null, true);
    } else {
        cb(new Error("Only PDF files are allowed"));
    }
};

export const uploadPdf = multer({
    storage,
    fileFilter: pdfFileFilter,
    limits: {
        fileSize: 20 * 1024 * 1024, // 20 MB limit
    },
}).single("file");
