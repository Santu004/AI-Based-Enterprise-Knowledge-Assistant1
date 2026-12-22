import nodemailer from "nodemailer";
import { envConfig, parseSmtpPort } from "./envConfig.js";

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

export default transporter;