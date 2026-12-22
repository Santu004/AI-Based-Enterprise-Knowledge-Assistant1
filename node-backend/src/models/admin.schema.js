import mongoose, { Schema } from "mongoose";

const adminSchema = new Schema({
    companyId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "company",
        required: true,
        index: true,
    },
    name: {
        type: String,
        required: true,
        minLength: 2,
        maxLength: 100,
        trim: true,
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true,
    },
    passwordHash: {
        type: String,
        required: true,
    },
    role: {
        type: String,
        enum: ["admin"],
        default: "admin",
    },
    isFirstLogin: {
        type: Boolean,
        default: true,
    },
    tempPasswordExpiresAt: {
        type: Date,
        default: null,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    sessionVersion: {
        type: Number,
        default: 0,
        min: 0,
    },
}, { timestamps: true });

const Admin = mongoose.model("admin", adminSchema);
export default Admin;