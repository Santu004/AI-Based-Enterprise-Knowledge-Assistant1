import mongoose, { Schema } from "mongoose";

const companySchema = new Schema({
    name: {
        type: String,
        required: true,
        trim: true,
        unique: true,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
}, { timestamps: true });

const Company = mongoose.model("company", companySchema);

export default Company;
