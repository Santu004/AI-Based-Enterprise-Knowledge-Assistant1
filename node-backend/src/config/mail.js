import axios from "axios";
import nodemailer from "nodemailer";
import { envConfig, parseSmtpPort } from "./envConfig.js";

export const BREVO_EMAIL_API_URL = "https://api.brevo.com/v3/smtp/email";
export const BREVO_EMAIL_TIMEOUT_MS = 15000;

export const buildMailTransportOptions = (env = envConfig) => {
    const port = parseSmtpPort(env.SMTP_PORT);
    return {
        host: env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: {
            user: env.SMTP_USER,
            pass: env.SMTP_PASS,
        },
    };
};

const initialTransportOptions = Number.isInteger(envConfig.SMTP_PORT)
    ? buildMailTransportOptions(envConfig)
    : {
        host: envConfig.SMTP_HOST,
        port: undefined,
        secure: false,
        auth: {
            user: envConfig.SMTP_USER,
            pass: envConfig.SMTP_PASS,
        },
    };

const transporter = nodemailer.createTransport(initialTransportOptions);

const sendViaBrevo = async ({ to, subject, text, html }, env = envConfig) => {
    const apiKey = typeof env.BREVO_API_KEY === "string" ? env.BREVO_API_KEY.trim() : "";
    const senderEmail = typeof env.BREVO_SENDER_EMAIL === "string" ? env.BREVO_SENDER_EMAIL.trim() : "";
    const senderName =
        typeof env.BREVO_SENDER_NAME === "string" && env.BREVO_SENDER_NAME.trim()
            ? env.BREVO_SENDER_NAME.trim()
            : "Enterprise Knowledge Assistant";

    if (!apiKey || !senderEmail) {
        throw new Error("Brevo email provider is missing required configuration (BREVO_API_KEY, BREVO_SENDER_EMAIL)");
    }

    const payload = {
        sender: {
            email: senderEmail,
            name: senderName,
        },
        to: [{ email: to }],
        subject,
    };

    if (typeof html === "string" && html.length > 0) {
        payload.htmlContent = html;
    }
    if (typeof text === "string" && text.length > 0) {
        payload.textContent = text;
    }

    try {
        const response = await axios.post(BREVO_EMAIL_API_URL, payload, {
            headers: {
                "api-key": apiKey,
                "Content-Type": "application/json",
                Accept: "application/json",
            },
            timeout: BREVO_EMAIL_TIMEOUT_MS,
        });
        return response?.data;
    } catch (error) {
        // Surface upstream status cleanly without attaching Axios config/headers (api-key) or secrets.
        const status = error?.response?.status;
        if (status !== undefined) {
            const upstreamErr = new Error(`Brevo email API failed with status ${status}`);
            upstreamErr.statusCode = status;
            throw upstreamErr;
        }
        const code = error?.code ? ` (${error.code})` : "";
        throw new Error(`Brevo email API request failed${code}`);
    }
};

export const sendEmail = async (mailOptions, env = envConfig) => {
    const provider = String(env.EMAIL_PROVIDER || "smtp").trim().toLowerCase() || "smtp";

    if (provider === "brevo") {
        return sendViaBrevo(mailOptions, env);
    }

    if (provider === "smtp") {
        return transporter.sendMail(mailOptions);
    }

    throw new Error(`Unsupported EMAIL_PROVIDER: ${provider}`);
};

export default transporter;