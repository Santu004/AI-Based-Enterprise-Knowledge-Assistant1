import axios from "axios";
import { envConfig } from "../config/envConfig.js";

export const queryAI = async ({
    question,
    documentId = null,
    chatHistory = [],
}) => {
    console.log("\n========== AI REQUEST ==========");
    console.log("Question:", question);
    console.log("Document ID:", documentId);
    console.log("Chat history count:", chatHistory.length);
    console.log("Chat history:", chatHistory);
    console.log("================================\n");

    const response = await axios.post(
        `${envConfig.AI_SERVICE_URL}/query`,
        {
            question,
            document_id: documentId,
            chat_history: chatHistory,
        },
        {
            timeout: 120000,
        }
    );

    return response.data;
};

export const ingestDocument = async ({ fileUrl, documentId, filename }) => {
    console.log("\n========== AI INGEST REQUEST ==========");
    console.log("File URL:", fileUrl);
    console.log("Document ID:", documentId);
    console.log("Filename:", filename);
    console.log("=======================================\n");

    const response = await axios.post(
        `${envConfig.AI_SERVICE_URL}/ingest`,
        {
            file_url: fileUrl,
            document_id: documentId,
            filename: filename,
        },
        {
            timeout: 600000, // 10 minutes
        }
    );

    return response.data;
};

export const deleteDocumentVectors = async (documentId) => {
    console.log("\n========== AI DELETE VECTORS REQUEST ==========");
    console.log("Document ID:", documentId);
    console.log("==============================================\n");

    const response = await axios.delete(
        `${envConfig.AI_SERVICE_URL}/documents/${documentId}`,
        {
            timeout: 60000,
        }
    );

    return response.data;
};
