import dotenv from 'dotenv';
dotenv.config();

const port = process.env.PORT || 5000;
const rawCorsOrigin = process.env.CORS_ORIGIN || process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const corsOrigins = rawCorsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export const envConfig = {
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

    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,

    AI_SERVICE_URL: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000',
    BACKEND_INTERNAL_URL: process.env.BACKEND_INTERNAL_URL || `http://127.0.0.1:${port}`,
    INTERNAL_API_KEY: process.env.INTERNAL_API_KEY,
    ADMIN_SIGNUP_KEY: process.env.ADMIN_SIGNUP_KEY,
    TRUST_PROXY_HOPS: process.env.TRUST_PROXY_HOPS,
    CORS_ORIGIN: corsOrigins.length > 0 ? corsOrigins : ['http://localhost:5173'],
    CLIENT_ORIGIN: corsOrigins[0] || 'http://localhost:5173',
};
