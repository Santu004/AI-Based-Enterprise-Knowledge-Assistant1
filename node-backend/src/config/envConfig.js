import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_FRONTEND_DIST_PATH = path.resolve(BACKEND_ROOT, '../frontend/dist');
const SUPPORTED_EMAIL_PROVIDERS = new Set(['smtp', 'brevo']);

const port = process.env.PORT || 5000;
const rawCorsOrigin = process.env.CORS_ORIGIN || process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const corsOrigins = rawCorsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const normalizeEmailProvider = (rawValue) => {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return 'smtp';
    }
    return String(rawValue).trim().toLowerCase();
};

const resolveFrontendDistPath = (rawValue) => {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return DEFAULT_FRONTEND_DIST_PATH;
    }
    return path.resolve(BACKEND_ROOT, String(rawValue).trim());
};

const parsePositiveMs = (rawValue, fallbackMs) => {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return fallbackMs;
    }
    const parsed = Number(rawValue);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallbackMs;
};

export const parseSmtpPort = (rawValue) => {
    if (rawValue === undefined || rawValue === null) {
        throw new Error('Invalid or missing SMTP_PORT');
    }
    const trimmed = String(rawValue).trim();
    if (!/^\d+$/.test(trimmed)) {
        throw new Error('Invalid or missing SMTP_PORT');
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        throw new Error('Invalid or missing SMTP_PORT');
    }
    return parsed;
};

const parseOptionalSmtpPort = (rawValue) => {
    if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
        return undefined;
    }
    try {
        return parseSmtpPort(rawValue);
    } catch {
        return Number.NaN;
    }
};

const isNonEmptyString = (value) => typeof value === 'string' && value.trim().length > 0;
const isBasicEmail = (value) => isNonEmptyString(value) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

const areValidHttpsOrigins = (rawOrigins) => {
    const origins = Array.isArray(rawOrigins)
        ? rawOrigins
        : typeof rawOrigins === 'string'
            ? rawOrigins.split(',')
            : [];
    const cleaned = origins.map((origin) => String(origin || '').trim()).filter(Boolean);
    if (cleaned.length === 0) {
        return false;
    }
    return cleaned.every((origin) => {
        if (origin.includes('*')) {
            return false;
        }
        try {
            const parsed = new URL(origin);
            return (
                parsed.protocol === 'https:' &&
                Boolean(parsed.hostname) &&
                !parsed.username &&
                !parsed.password &&
                parsed.search === '' &&
                parsed.hash === '' &&
                (parsed.pathname === '/' || parsed.pathname === '')
            );
        } catch {
            return false;
        }
    });
};

const REQUIRED_ENV_KEYS = [
    'MONGODB_URI',
    'REDIS_HOST',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'INTERNAL_API_KEY',
    'CLOUDINARY_CLOUD_NAME',
    'CLOUDINARY_API_KEY',
    'CLOUDINARY_API_SECRET',
];

const REQUIRED_SMTP_KEYS = [
    'SMTP_HOST',
    'SMTP_USER',
    'SMTP_PASS',
];

export const validateStartupConfig = (env = envConfig) => {
    const invalidOrMissing = [];

    for (const key of REQUIRED_ENV_KEYS) {
        if (!isNonEmptyString(env[key])) {
            invalidOrMissing.push(key);
        }
    }

    const emailProvider = normalizeEmailProvider(env.EMAIL_PROVIDER);
    if (!SUPPORTED_EMAIL_PROVIDERS.has(emailProvider)) {
        invalidOrMissing.push('EMAIL_PROVIDER');
    } else if (emailProvider === 'smtp') {
        for (const key of REQUIRED_SMTP_KEYS) {
            if (!isNonEmptyString(env[key])) {
                invalidOrMissing.push(key);
            }
        }
        try {
            parseSmtpPort(env.SMTP_PORT);
        } catch {
            invalidOrMissing.push('SMTP_PORT');
        }
    } else if (emailProvider === 'brevo') {
        if (!isNonEmptyString(env.BREVO_API_KEY)) {
            invalidOrMissing.push('BREVO_API_KEY');
        }
        if (!isBasicEmail(env.BREVO_SENDER_EMAIL)) {
            invalidOrMissing.push('BREVO_SENDER_EMAIL');
        }
    }

    const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV;
    if (nodeEnv === 'production') {
        if (!isNonEmptyString(env.ADMIN_SIGNUP_KEY)) {
            invalidOrMissing.push('ADMIN_SIGNUP_KEY');
        }
        if (!areValidHttpsOrigins(env.CORS_ORIGIN)) {
            invalidOrMissing.push('CORS_ORIGIN');
        }
    }

    if (invalidOrMissing.length > 0) {
        throw new Error(
            `Missing or invalid required environment variables: ${invalidOrMissing.join(', ')}`
        );
    }
};

export const envConfig = {
    NODE_ENV: process.env.NODE_ENV || 'development',
    PORT: port,
    MONGODB_URI: process.env.MONGODB_URI,

    REDIS_USERNAME: process.env.REDIS_USERNAME || 'default',
    REDIS_PASSWORD: process.env.REDIS_PASSWORD,
    REDIS_HOST: process.env.REDIS_HOST,
    REDIS_PORT: process.env.REDIS_PORT,

    JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET,
    JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET,

    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,

    EMAIL_PROVIDER: normalizeEmailProvider(process.env.EMAIL_PROVIDER),
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    BREVO_SENDER_EMAIL: process.env.BREVO_SENDER_EMAIL,
    BREVO_SENDER_NAME: process.env.BREVO_SENDER_NAME || 'Enterprise Knowledge Assistant',

    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: parseOptionalSmtpPort(process.env.SMTP_PORT),
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,

    SERVE_FRONTEND: process.env.SERVE_FRONTEND === 'true',
    FRONTEND_DIST_PATH: resolveFrontendDistPath(process.env.FRONTEND_DIST_PATH),

    AI_SERVICE_URL: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000',
    AI_QUERY_TIMEOUT_MS: parsePositiveMs(process.env.AI_QUERY_TIMEOUT_MS, 90000),
    AI_INGEST_TIMEOUT_MS: parsePositiveMs(process.env.AI_INGEST_TIMEOUT_MS, 65000),
    AI_DELETE_TIMEOUT_MS: parsePositiveMs(process.env.AI_DELETE_TIMEOUT_MS, 65000),
    BACKEND_INTERNAL_URL: process.env.BACKEND_INTERNAL_URL || `http://127.0.0.1:${port}`,
    INTERNAL_API_KEY: process.env.INTERNAL_API_KEY,
    ADMIN_SIGNUP_KEY: process.env.ADMIN_SIGNUP_KEY,
    TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS ?? process.env.TRUST_PROXY,
    ENABLE_EMPLOYEE_IMPORT: process.env.ENABLE_EMPLOYEE_IMPORT === 'true',
    CORS_ORIGIN: corsOrigins.length > 0 ? corsOrigins : ['http://localhost:5173'],
    CLIENT_ORIGIN: corsOrigins[0] || 'http://localhost:5173',
};
