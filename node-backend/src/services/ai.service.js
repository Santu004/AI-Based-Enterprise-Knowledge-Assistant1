import axios from "axios";
import { envConfig } from "../config/envConfig.js";
import { AppError } from "../utils/AppError.js";

const DEFAULT_RETRY_DELAY_MS = 500;
const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);

const getAIServiceBaseUrl = () => envConfig.AI_SERVICE_URL.replace(/\/+$/, "");

const buildRequestConfig = (timeout, requestId = null) => {
    const headers = {
        "X-Internal-Key": envConfig.INTERNAL_API_KEY ?? "",
    };

    if (typeof requestId === "string" && requestId.trim()) {
        headers["X-Request-ID"] = requestId.trim();
    }

    return {
        headers,
        timeout,
    };
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isTimeoutError = (error) => {
    const code = error?.code;
    const name = error?.name;
    return (
        code === "ECONNABORTED" ||
        code === "ETIMEDOUT" ||
        code === "ERR_CANCELED" ||
        name === "AbortError" ||
        /timeout|timed out/i.test(error?.message || "")
    );
};

export const isTransientAIError = (error, { retryOnTimeout = true } = {}) => {
    const status = error?.response?.status;
    if (status !== undefined) {
        return TRANSIENT_STATUS_CODES.has(status);
    }

    if (!retryOnTimeout && isTimeoutError(error)) {
        return false;
    }

    return true;
};

const mapAIError = (error) => {
    if (error instanceof AppError) {
        return error;
    }

    const status = error?.response?.status;

    if (status === 429) {
        return new AppError("AI service is temporarily busy. Please try again shortly.", 429);
    }

    if (status === 504 || isTimeoutError(error)) {
        return new AppError("AI service timed out. Please try again.", 504);
    }

    return new AppError("AI service is temporarily unavailable. Please try again.", 502);
};

const callAIWithRetry = async (
    operationFn,
    { retryDelayMs = DEFAULT_RETRY_DELAY_MS, retryOnTimeout = true } = {}
) => {
    try {
        return await operationFn();
    } catch (firstError) {
        if (!isTransientAIError(firstError, { retryOnTimeout })) {
            throw mapAIError(firstError);
        }

        await sleep(retryDelayMs);

        try {
            return await operationFn();
        } catch (retryError) {
            throw mapAIError(retryError);
        }
    }
};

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
    requestId = null,
}) => {
    const resolvedCompanyId = resolveCompanyId(company_id, companyId, "query");

    const response = await callAIWithRetry(
        () =>
            axios.post(
                `${getAIServiceBaseUrl()}/query`,
                {
                    question,
                    company_id: resolvedCompanyId,
                    document_id: documentId,
                    chat_history: chatHistory,
                },
                buildRequestConfig(envConfig.AI_QUERY_TIMEOUT_MS, requestId)
            ),
        { retryOnTimeout: false }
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
    requestId = null,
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

    const response = await callAIWithRetry(() =>
        axios.post(
            `${getAIServiceBaseUrl()}/ingest`,
            payload,
            buildRequestConfig(envConfig.AI_INGEST_TIMEOUT_MS, requestId)
        )
    );

    return {
        status: response.status,
        data: response.data,
    };
};

export const deleteDocumentVectors = async (
    documentId,
    companyId,
    { requestId = null } = {}
) => {
    const resolvedCompanyId = resolveCompanyId(companyId, undefined, "delete");
    const encodedDocId = encodeURIComponent(String(documentId));
    const encodedCompanyId = encodeURIComponent(resolvedCompanyId);

    const response = await callAIWithRetry(() =>
        axios.delete(
            `${getAIServiceBaseUrl()}/documents/${encodedDocId}?company_id=${encodedCompanyId}`,
            buildRequestConfig(envConfig.AI_DELETE_TIMEOUT_MS, requestId)
        )
    );

    return response.data;
};
