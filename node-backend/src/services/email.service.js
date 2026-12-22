import { envConfig } from "../config/envConfig.js";

import transporter from "../config/mail.js";

const escapeHtml = (value = "") =>
    String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");

export const sendAdminCredentialsToMail = async ({
    email,
    name,
    temporaryPassword,
}) => {
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeTempPassword = escapeHtml(temporaryPassword);

    await transporter.sendMail({
        from: `"Enterprise Assistant" <${envConfig.SMTP_USER}>`,
        to: email,
        subject: "Your Admin Account Credentials",
        text: [
            `Welcome, ${name}!`,
            "",
            "Your administrator account has been created.",
            `Login Email: ${email}`,
            `Temporary Password: ${temporaryPassword}`,
            "",
            "This temporary password expires in 7 days and must be changed on your first login.",
            "Do not share these credentials with anyone.",
        ].join("\n"),
        html: `
            <h2>Welcome, ${safeName}!</h2>

            <p>Your administrator account has been created.</p>

            <p><strong>Login Email:</strong> ${safeEmail}</p>

            <p>
                <strong>Temporary Password:</strong>
                ${safeTempPassword}
            </p>

            <p>
                Please log in using these credentials.
                This temporary password expires in <strong>7 days</strong> and
                must be changed on your first login.
            </p>

            <p>
                <strong>Important:</strong>
                Do not share these credentials with anyone.
            </p>
        `,
    });
};

export const sendEmployeeCredentialsToMail = async ({
    email,
    name,
    temporaryPassword,
}) => {
    const safeName = escapeHtml(name);
    const safeEmail = escapeHtml(email);
    const safeTempPassword = escapeHtml(temporaryPassword);

    await transporter.sendMail({
        from: `"Enterprise Assistant" <${envConfig.SMTP_USER}>`,
        to: email,
        subject: "Your Employee Account Credentials",
        html: `
            <h2>Welcome, ${safeName}!</h2>

            <p>Your employee account has been created.</p>

            <p><strong>Login Email:</strong> ${safeEmail}</p>

            <p>
                <strong>Temporary Password:</strong>
                ${safeTempPassword}
            </p>

            <p>
                Please log in using these credentials.
                Since this is your first login, you will be
                required to change your password.
            </p>

            <p>
                <strong>Important:</strong>
                Do not share these credentials with anyone.
            </p>
        `,
    });
};