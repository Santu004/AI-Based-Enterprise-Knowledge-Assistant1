/**
 * One-time backfill script for missing temporary password expiry dates (D03).
 *
 * Usage (from `node-backend/`):
 *   node scripts/backfill_temp_expiry.js           # dry-run (default; no writes)
 *   node scripts/backfill_temp_expiry.js --apply   # sets tempPasswordExpiresAt = now + 7 days
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

import connectMongoDB from "../src/config/mongoDB.js";
import Admin from "../src/models/admin.schema.js";
import Employee from "../src/models/employee.schema.js";
import { TEMP_PASSWORD_TTL_MS } from "../src/utils/generatePassword.js";

const missingExpiryFilter = {
    isFirstLogin: true,
    $or: [
        { tempPasswordExpiresAt: { $exists: false } },
        { tempPasswordExpiresAt: null },
    ],
};

export const backfillTempPasswordExpiry = async ({
    AdminModel = Admin,
    EmployeeModel = Employee,
    apply = false,
    now = new Date(),
} = {}) => {
    const baseTime = now instanceof Date ? now.getTime() : new Date(now).getTime();
    const expiresAt = new Date(baseTime + TEMP_PASSWORD_TTL_MS);

    const [adminsMatched, employeesMatched] = await Promise.all([
        AdminModel.countDocuments(missingExpiryFilter),
        EmployeeModel.countDocuments(missingExpiryFilter),
    ]);

    if (!apply) {
        return {
            apply: false,
            adminsMatched,
            employeesMatched,
            adminsUpdated: 0,
            employeesUpdated: 0,
        };
    }

    const update = { $set: { tempPasswordExpiresAt: expiresAt } };
    const [adminsResult, employeesResult] = await Promise.all([
        AdminModel.updateMany(missingExpiryFilter, update),
        EmployeeModel.updateMany(missingExpiryFilter, update),
    ]);

    return {
        apply: true,
        adminsMatched,
        employeesMatched,
        adminsUpdated: adminsResult?.modifiedCount ?? 0,
        employeesUpdated: employeesResult?.modifiedCount ?? 0,
    };
};

const main = async () => {
    const apply = process.argv.includes("--apply");
    await connectMongoDB();

    try {
        const summary = await backfillTempPasswordExpiry({ apply });
        console.log(
            apply ? "Applied tempPasswordExpiresAt backfill:" : "Dry-run tempPasswordExpiresAt backfill (pass --apply to write):"
        );
        console.log(`  admins matched:    ${summary.adminsMatched}, updated: ${summary.adminsUpdated}`);
        console.log(`  employees matched: ${summary.employeesMatched}, updated: ${summary.employeesUpdated}`);
    } finally {
        await mongoose.disconnect();
    }
};

const currentFile = path.resolve(fileURLToPath(import.meta.url));
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : "";
const isDirectRun =
    Boolean(entryFile) &&
    (process.platform === "win32"
        ? currentFile.toLowerCase() === entryFile.toLowerCase()
        : currentFile === entryFile);

if (isDirectRun) {
    main().catch((error) => {
        console.error("Backfill failed:", error.message);
        process.exit(1);
    });
}
