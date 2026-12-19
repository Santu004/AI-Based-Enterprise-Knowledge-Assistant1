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
    fileUrl: {
        type: String,
        required: true,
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

const Document = mongoose.model("document", docSchema);

export default Document;
