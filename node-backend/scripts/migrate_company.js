/**
 * One-off migration script for multi-company isolation (Part 1.7).
 *
 * Usage (from `node-backend/`):
 *   node scripts/migrate_company.js
 *
 * Optional flag (run AFTER Step 7.6B updates ai-service to store company_id in Pinecone):
 *   node scripts/migrate_company.js --reingest
 */

import mongoose from "mongoose";

import connectMongoDB from "../src/config/mongoDB.js";
import { envConfig } from "../src/config/envConfig.js";
import Company from "../src/models/company.schema.js";
import Admin from "../src/models/admin.schema.js";
import Employee from "../src/models/employee.schema.js";
import Document from "../src/models/document.schema.js";
import Chat from "../src/models/chat.schema.js";
import { ingestDocument } from "../src/services/ai.service.js";
import {
    generateSignedPdfUrl,
    MAX_SIGNED_PDF_TTL_SECONDS,
} from "../src/services/cloudinary.service.js";

const shouldReingest = process.argv.includes("--reingest");

const missingCompanyFilter = {
    $or: [
        { companyId: { $exists: false } },
        { companyId: null },
    ],
};

async function findOrCreateDefaultCompany() {
    const firstLegacyAdmin = await Admin.collection.findOne(
        { company_name: { $type: "string", $ne: "" } },
        { sort: { createdAt: 1, _id: 1 } }
    );

    const rawName = firstLegacyAdmin?.company_name;
    const defaultName = typeof rawName === "string" && rawName.trim()
        ? rawName.trim()
        : "Default";

    let company = await Company.findOne({ name: defaultName });
    let created = false;

    if (!company) {
        company = await Company.create({ name: defaultName });
        created = true;
    }

    return { company, created };
}

async function dropLegacyEmpIdUniqueIndex() {
    const indexes = await Employee.collection.indexes();
    const dropped = [];

    for (const index of indexes) {
        const keyFields = Object.keys(index.key || {});
        const isLegacyGlobalEmpIdUnique =
            keyFields.length === 1 &&
            index.key.empId === 1 &&
            index.unique === true;

        if (isLegacyGlobalEmpIdUnique) {
            await Employee.collection.dropIndex(index.name);
            dropped.push(index.name);
        }
    }

    await Employee.syncIndexes();
    return dropped;
}

async function reingestCompletedDocuments() {
    const completedDocs = await Document.find({ status: "completed" }).lean();
    const baseInternalUrl = envConfig.BACKEND_INTERNAL_URL.replace(/\/+$/, "");

    let triggered = 0;
    let failed = 0;

    for (const doc of completedDocs) {
        if (!doc.companyId) {
            console.warn(`Skipping document ${doc._id}: missing companyId`);
            failed += 1;
            continue;
        }

        if (!doc.publicId) {
            console.warn(`Skipping document ${doc._id}: missing publicId`);
            failed += 1;
            continue;
        }

        try {
            const signedFileUrl = generateSignedPdfUrl(
                doc.publicId,
                MAX_SIGNED_PDF_TTL_SECONDS
            );
            await ingestDocument({
                document_id: doc._id.toString(),
                company_id: doc.companyId.toString(),
                filename: doc.filename,
                file_url: signedFileUrl,
                callback_url: `${baseInternalUrl}/api/internal/documents/${doc._id}/status`,
            });
            triggered += 1;
            console.log(`Queued re-ingest for document ${doc._id} (${doc.filename})`);
        } catch (error) {
            failed += 1;
            console.error(`Failed to re-ingest document ${doc._id}: ${error?.name || "Error"}`);
        }
    }

    return { total: completedDocs.length, triggered, failed };
}

async function main() {
    await connectMongoDB();

    try {
        const { company, created } = await findOrCreateDefaultCompany();
        console.log(
            `${created ? "Created" : "Reusing"} default company "${company.name}" (${company._id})`
        );

        const [adminsResult, employeesResult, documentsResult, chatsResult] = await Promise.all([
            Admin.collection.updateMany(missingCompanyFilter, { $set: { companyId: company._id } }),
            Employee.collection.updateMany(missingCompanyFilter, { $set: { companyId: company._id } }),
            Document.collection.updateMany(missingCompanyFilter, { $set: { companyId: company._id } }),
            Chat.collection.updateMany(missingCompanyFilter, { $set: { companyId: company._id } }),
        ]);

        const unsetLegacyNameResult = await Admin.collection.updateMany(
            { company_name: { $exists: true } },
            { $unset: { company_name: "" } }
        );

        const droppedIndexes = await dropLegacyEmpIdUniqueIndex();

        console.log("Migration summary:");
        console.log(`  admins updated (companyId):       ${adminsResult.modifiedCount}`);
        console.log(`  admins unset (company_name):      ${unsetLegacyNameResult.modifiedCount}`);
        console.log(`  employees updated (companyId):    ${employeesResult.modifiedCount}`);
        console.log(`  documents updated (companyId):    ${documentsResult.modifiedCount}`);
        console.log(`  chats updated (companyId):        ${chatsResult.modifiedCount}`);
        console.log(
            `  legacy employee indexes dropped:  ${droppedIndexes.length > 0 ? droppedIndexes.join(", ") : "none"}`
        );
        console.log("  employee indexes synced:          { companyId: 1, empId: 1 } unique");

        if (shouldReingest) {
            console.warn(
                "WARNING: --reingest deletes existing vectors before writing new ones. " +
                "Run this only after the D07 non-empty chunk guard (NO_USABLE_CONTENT) is deployed."
            );
            const reingestSummary = await reingestCompletedDocuments();
            console.log(
                `Re-ingest summary: ${reingestSummary.triggered}/${reingestSummary.total} queued, ${reingestSummary.failed} failed`
            );
        } else {
            console.log(
                "\nNext step: existing Pinecone vectors do not yet contain company_id metadata."
            );
            console.log(
                "After Step 7.6B updates ai-service, re-ingest all completed documents via:"
            );
            console.log("  node scripts/migrate_company.js --reingest");
        }
    } finally {
        await mongoose.disconnect();
    }
}

main().catch((error) => {
    console.error("Migration failed:", error);
    process.exit(1);
});
