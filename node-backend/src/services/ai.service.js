import axios from "axios";
import { envConfig } from "../config/envConfig.js";
import { AppError } from "../utils/AppError.js";

const getAIServiceBaseUrl = () => envConfig.AI_SERVICE_URL.replace(/\/+$/, "");

const buildRequestConfig = (timeout) => ({
    headers: {
        "X-Internal-Key": envConfig.INTERNAL_API_KEY ?? "",
    },
    timeout,
});

const resolveCompanyId = (company_id, companyId, contextLabel) => {
    const resolved = company_id ?? companyId;
    if (resolved === undefined || resolved === null || !String(resolved).trim()) {
        throw new AppError(`company_id is required for AI ${contextLabel}`, 400);
    }
    return String(resolved).trim();
};

export const queryAI = async ({
    question,
    company_id,
    companyId,
    documentId = null,
    chatHistory = [],
}) => {
    const resolvedCompanyId = resolveCompanyId(company_id, companyId, "query");

    const response = await axios.post(
        `${getAIServiceBaseUrl()}/query`,
        {
            question,
            company_id: resolvedCompanyId,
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
    company_id,
    companyId,
    filename,
    file_url,
    fileUrl,
    callback_url = null,
    callbackUrl = null,
}) => {
    const resolvedCompanyId = resolveCompanyId(company_id, companyId, "ingestion");

    const payload = {
        document_id: document_id ?? documentId,
        company_id: resolvedCompanyId,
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
