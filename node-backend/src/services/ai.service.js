import axios from "axios";
import { envConfig } from "../config/envConfig.js";

const getAIServiceBaseUrl = () => envConfig.AI_SERVICE_URL.replace(/\/+$/, "");

const buildRequestConfig = (timeout) => ({
    headers: {
        "X-Internal-Key": envConfig.INTERNAL_API_KEY ?? "",
    },
    timeout,
});

export const queryAI = async ({
    question,
    documentId = null,
    chatHistory = [],
}) => {
    const response = await axios.post(
        `${getAIServiceBaseUrl()}/query`,
        {
            question,
            document_id: documentId,
            chat_history: chatHistory,
        },
        buildRequestConfig(120000)
    );

    return response.data;
};

export const ingestDocument = async ({
    document_id,
    documentId,
    filename,
    file_url,
    fileUrl,
    callback_url = null,
    callbackUrl = null,
}) => {
    const payload = {
        document_id: document_id ?? documentId,
        filename,
        file_url: file_url ?? fileUrl,
    };

    const resolvedCallbackUrl = callback_url ?? callbackUrl;
    if (resolvedCallbackUrl) {
        payload.callback_url = resolvedCallbackUrl;
    }

    const response = await axios.post(
        `${getAIServiceBaseUrl()}/ingest`,
        payload,
        buildRequestConfig(600000) // 10 minutes
    );

    return {
        status: response.status,
        data: response.data,
    };
};

export const deleteDocumentVectors = async (documentId) => {
    const response = await axios.delete(
        `${getAIServiceBaseUrl()}/documents/${documentId}`,
        buildRequestConfig(60000)
    );

    return response.data;
};
