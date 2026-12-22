import mongoose, { Schema } from "mongoose";

const docSchema = new Schema({
    companyId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "company",
        required: true,
        index: true,
    },
    filename: {
        type: String,
        required: true,
        trim: true,
    },
    normalizedFilename: {
        type: String,
        default: null,
    },
    fileHash: {
        type: String,
        default: null,
    },
    fileUrl: {
        type: String,
        required: false,
        default: null,
    },
    publicId: {
        type: String,
        default: null,
    },
    size: {
        type: Number,
        default: 0,
    },
    status: {
        type: String,
        enum: ["processing", "completed", "failed"],
        default: "processing",
    },
    pages: {
        type: Number,
        default: 0,
    },
    chunks: {
        type: Number,
        default: 0,
    },
    error: {
        type: String,
        default: null,
    },
    uploadedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "admin",
        required: true,
    },
}, { timestamps: true });

docSchema.index(
    { companyId: 1, normalizedFilename: 1 },
    {
        unique: true,
        partialFilterExpression: {
            normalizedFilename: { $type: "string" },
            status: { $in: ["processing", "completed"] },
        },
    }
);

docSchema.index(
    { companyId: 1, fileHash: 1 },
    {
        unique: true,
        partialFilterExpression: {
            fileHash: { $type: "string" },
            status: { $in: ["processing", "completed"] },
        },
    }
);

const Document = mongoose.model("document", docSchema);

export default Document;
