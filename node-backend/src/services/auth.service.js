import crypto from "crypto";
import mongoose from "mongoose";

import transporter from "../config/mail.js";
import { envConfig } from "../config/envConfig.js";

import Admin from "../models/admin.schema.js";
import Company from "../models/company.schema.js";
import Employee from "../models/employee.schema.js";

import { redisClient } from "../config/redisDB.js";

import { AppError } from "../utils/AppError.js";
import generatePassword from "../utils/generatePassword.js";
import { comparePassword, hashPassword } from "../utils/hash.js";
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from "../utils/jwt.js";
import { sendAdminCredentialsToMail } from "./email.service.js";

const OTP_TTL_SECONDS = 10 * 60;
const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const TEMP_PASSWORD_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EXPIRED_TEMP_PASSWORD_MESSAGE = "Temporary password has expired. Please contact your administrator to reissue credentials.";
const FORGOT_PASSWORD_GENERIC_MESSAGE = "OTP sent successfully";
const OTP_LOCKOUT_MESSAGE = "Too many attempts. Request a new OTP.";

const normalizeEmail = (email) => email.trim().toLowerCase();

const findOrCreateCompany = async (companyName) => {
    if (typeof companyName !== "string" || !companyName.trim()) {
        throw new AppError("Company name is required", 400);
    }

    const trimmedName = companyName.trim();
    const existingCompany = await Company.findOne({ name: trimmedName });
    if (existingCompany) {
        return existingCompany;
    }

    try {
        return await Company.create({ name: trimmedName });
    } catch (error) {
        if (error.code === 11000) {
            const racedCompany = await Company.findOne({ name: trimmedName });
            if (racedCompany) {
                return racedCompany;
            }
        }
        if (error.name === "ValidationError") {
            throw new AppError(error.message, 400);
        }
        throw error;
    }
};

const simulateOtpWork = async () => {
    crypto.createHash("sha256").update(crypto.randomBytes(32)).digest("hex");
    await new Promise((resolve) => setTimeout(resolve, 15 + crypto.randomInt(0, 25)));
};

const findUserByLoginType = async (loginType, email) => {
    if (loginType === "admin") {
        return Admin.findOne({ email });
    }
    if (loginType === "employee") {
        return Employee.findOne({ email });
    }
    throw new AppError("Invalid login type", 400);
};

const createTempPasswordAdminRecord = async ({ companyId, name, email }) => {
    const trimmedName = name.trim();
    const temporaryPassword = generatePassword();
    const passwordHash = await hashPassword(temporaryPassword);
    const tempPasswordExpiresAt = new Date(Date.now() + TEMP_PASSWORD_TTL_MS);

    let admin;
    try {
        admin = await Admin.create({
            companyId,
            name: trimmedName,
            email,
            passwordHash,
            role: "admin",
            isFirstLogin: true,
            tempPasswordExpiresAt,
        });
    } catch (error) {
        if (error.code === 11000) {
            throw new AppError("Admin already exists", 409);
        }
        if (error.name === "ValidationError") {
            throw new AppError(error.message, 400);
        }
        throw error;
    }

    try {
        await sendAdminCredentialsToMail({
            email,
            name: trimmedName,
            temporaryPassword,
        });
    } catch (emailError) {
        await Admin.findOneAndDelete({ _id: admin._id, companyId });
        console.error(`Failed to send admin credentials email to ${email}:`, emailError.message);
        throw new AppError("Failed to send admin credentials email", 502);
    }

    return admin;
};

// Sign-Up Admin (owner-only route: finds or creates Company from company_name)
export const createAdmin = async (body = {}) => {
    const { company_name, name, email } = body || {};

    if (
        typeof company_name !== "string" || !company_name.trim() ||
        typeof name !== "string" || !name.trim() ||
        typeof email !== "string" || !email.trim()
    ) {
        throw new AppError("Company name, name and email are required", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const existingAdmin = await Admin.findOne({ email: normalizedEmail });

    if (existingAdmin) {
        throw new AppError("Admin already exists", 409);
    }

    const company = await findOrCreateCompany(company_name);
    const admin = await createTempPasswordAdminRecord({
        companyId: company._id,
        name,
        email: normalizedEmail,
    });

    return {
        message: "Admin created successfully",
        adminId: admin._id,
        companyId: company._id,
    };
};

// Create an additional Admin inside the authenticated admin's own company
export const createAdminInCompany = async (body = {}, companyId) => {
    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        throw new AppError("Invalid company ID", 400);
    }

    const { name, email } = body || {};

    if (
        typeof name !== "string" || !name.trim() ||
        typeof email !== "string" || !email.trim()
    ) {
        throw new AppError("Name and email are required", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const existingAdmin = await Admin.findOne({ email: normalizedEmail });

    if (existingAdmin) {
        throw new AppError("Admin already exists", 409);
    }

    const admin = await createTempPasswordAdminRecord({
        companyId,
        name,
        email: normalizedEmail,
    });

    return {
        message: "Admin created successfully",
        adminId: admin._id,
        companyId: admin.companyId,
    };
};

// Login Admin / Employee Users
export const loginUser = async (body = {}) => {
    const { loginType, email, password } = body || {};

    if (
        typeof loginType !== "string" || !loginType ||
        typeof email !== "string" || !email.trim() ||
        typeof password !== "string" || !password
    ) {
        throw new AppError("Login type, email and password are required", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const user = await findUserByLoginType(loginType, normalizedEmail);

    if (!user) {
        throw new AppError("Invalid credentials", 401);
    }

    if (!user.isActive) {
        throw new AppError("Account is inactive", 403);
    }

    const isPasswordValid = await comparePassword(password, user.passwordHash);

    if (!isPasswordValid) {
        throw new AppError("Invalid credentials", 401);
    }

    if (
        user.isFirstLogin &&
        user.tempPasswordExpiresAt &&
        new Date(user.tempPasswordExpiresAt) < new Date()
    ) {
        throw new AppError(EXPIRED_TEMP_PASSWORD_MESSAGE, 403);
    }

    if (!user.companyId) {
        throw new AppError("Account is missing company assignment", 403);
    }

    const payload = {
        userId: user._id,
        role: user.role,
        companyId: user.companyId.toString(),
    };

    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    const decodedRefreshToken = verifyRefreshToken(refreshToken);

    await redisClient.set(
        `refresh:${decodedRefreshToken.jti}`,
        user._id.toString(),
        {
            EX: 7 * 24 * 60 * 60, // 7 days
        }
    );

    return {
        accessToken,
        refreshToken,
        requiresPasswordReset: Boolean(user.isFirstLogin),
        role: user.role,
    };
};

// Reset Password
export const resetUserPassword = async (body = {}) => {
    const {
        loginType,
        email,
        currentPassword,
        resetToken,
        newPassword,
    } = body || {};

    if (
        typeof loginType !== "string" || !loginType ||
        typeof email !== "string" || !email.trim() ||
        typeof newPassword !== "string" || !newPassword
    ) {
        throw new AppError("Login type, email and new password are required", 400);
    }

    if (!currentPassword && !resetToken) {
        throw new AppError("Current password or reset token is required", 400);
    }

    if (currentPassword && resetToken) {
        throw new AppError("Provide either current password or reset token, not both", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const user = await findUserByLoginType(loginType, normalizedEmail);

    if (!user) {
        throw new AppError("User not found", 404);
    }

    if (!user.isActive) {
        throw new AppError("Account is inactive", 403);
    }

    // First-login / current-password reset
    if (currentPassword) {
        if (typeof currentPassword !== "string") {
            throw new AppError("Invalid current password", 400);
        }

        const isPasswordValid = await comparePassword(currentPassword, user.passwordHash);

        if (!isPasswordValid) {
            throw new AppError("Current password is incorrect", 401);
        }

        if (
            user.isFirstLogin &&
            user.tempPasswordExpiresAt &&
            new Date(user.tempPasswordExpiresAt) < new Date()
        ) {
            throw new AppError(EXPIRED_TEMP_PASSWORD_MESSAGE, 403);
        }

        if (newPassword === currentPassword) {
            throw new AppError("New password must be different from current password", 400);
        }
    }

    // Forgot-password reset
    let hashedResetToken;

    if (resetToken) {
        if (typeof resetToken !== "string") {
            throw new AppError("Invalid reset token", 401);
        }

        hashedResetToken = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        const resetData = await redisClient.get(`password-reset:${hashedResetToken}`);

        if (!resetData) {
            throw new AppError("Invalid or expired reset token", 401);
        }

        const parsedData = JSON.parse(resetData);

        if (parsedData.loginType !== loginType || parsedData.email !== normalizedEmail) {
            throw new AppError("Invalid reset token", 401);
        }
    }

    const newPasswordHash = await hashPassword(newPassword);

    user.passwordHash = newPasswordHash;
    user.isFirstLogin = false;
    user.tempPasswordExpiresAt = null;

    await user.save();

    // Delete reset token only after password is successfully saved
    if (hashedResetToken) {
        await redisClient.del(`password-reset:${hashedResetToken}`);
    }

    return {
        isFirstLogin: user.isFirstLogin,
        message: "Password reset successfully",
    };
};

// Take the refresh token, verify it, and create a new Access Token
export const refreshUserAccessToken = async (body = {}) => {
    const { refreshToken } = body || {};

    if (!refreshToken || typeof refreshToken !== "string") {
        throw new AppError("Refresh token is required", 401);
    }

    let decoded;
    try {
        decoded = verifyRefreshToken(refreshToken);
    } catch {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    const storedUserId = await redisClient.get(`refresh:${decoded.jti}`);

    if (!storedUserId) {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    if (storedUserId !== decoded.userId.toString()) {
        throw new AppError("Invalid refresh token", 401);
    }

    if (!decoded.companyId || typeof decoded.companyId !== "string" || !decoded.companyId.trim()) {
        throw new AppError("Invalid refresh token", 401);
    }

    // Invalidate old refresh token
    await redisClient.del(`refresh:${decoded.jti}`);

    const payload = {
        userId: decoded.userId,
        role: decoded.role,
        companyId: decoded.companyId.trim(),
    };

    const accessToken = generateAccessToken(payload);
    const newRefreshToken = generateRefreshToken(payload);

    const newDecoded = verifyRefreshToken(newRefreshToken);

    await redisClient.set(
        `refresh:${newDecoded.jti}`,
        decoded.userId.toString(),
        {
            EX: 7 * 24 * 60 * 60,
        }
    );

    return {
        accessToken,
        refreshToken: newRefreshToken,
    };
};

// Logout user
export const logoutUser = async (body = {}) => {
    const { refreshToken } = body || {};

    if (!refreshToken || typeof refreshToken !== "string") {
        throw new AppError("Refresh token is required", 401);
    }

    let decoded;
    try {
        decoded = verifyRefreshToken(refreshToken);
    } catch {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    await redisClient.del(`refresh:${decoded.jti}`);

    return {
        message: "Logged out successfully",
    };
};

// Forgot Password
export const forgotPassword = async (body = {}) => {
    const { loginType, email } = body || {};

    if (
        typeof loginType !== "string" || !loginType ||
        typeof email !== "string" || !email.trim()
    ) {
        throw new AppError("Login type and email are required", 400);
    }

    if (loginType !== "admin" && loginType !== "employee") {
        throw new AppError("Invalid login type", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const otpKey = `otp:${loginType}:${normalizedEmail}`;
    const attemptsKey = `otp-attempts:${loginType}:${normalizedEmail}`;
    const cooldownKey = `otp-cooldown:${loginType}:${normalizedEmail}`;

    // Atomic 60s cooldown before DB lookup so account existence cannot leak via cooldown behavior
    const cooldownAcquired = await redisClient.set(cooldownKey, "1", {
        NX: true,
        EX: OTP_COOLDOWN_SECONDS,
    });
    if (!cooldownAcquired) {
        throw new AppError("Please wait 60 seconds before requesting another OTP.", 429);
    }

    const user = await findUserByLoginType(loginType, normalizedEmail);

    if (!user || !user.isActive) {
        await simulateOtpWork();
        return {
            message: FORGOT_PASSWORD_GENERIC_MESSAGE,
        };
    }

    // OTP generation and email sending
    const otp = crypto.randomInt(100000, 1000000).toString();

    const hashedOtp = crypto
        .createHash("sha256")
        .update(otp)
        .digest("hex");

    await redisClient.set(otpKey, hashedOtp, {
        EX: OTP_TTL_SECONDS,
    });
    await redisClient.del(attemptsKey);

    // Send the OTP to user's email
    await transporter.sendMail({
        from: envConfig.SMTP_USER,
        to: user.email,
        subject: "Password Reset OTP",
        text: `Your password reset OTP is ${otp}. It is valid for 10 minutes.`,
    });

    return {
        message: FORGOT_PASSWORD_GENERIC_MESSAGE,
    };
};

// Verify OTP
export const verifyOtp = async (body = {}) => {
    const { loginType, email, otp } = body || {};

    if (
        typeof loginType !== "string" || !loginType ||
        typeof email !== "string" || !email.trim() ||
        typeof otp !== "string" || !otp.trim()
    ) {
        throw new AppError("Login type, email and OTP are required", 400);
    }

    if (loginType !== "admin" && loginType !== "employee") {
        throw new AppError("Invalid login type", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const otpKey = `otp:${loginType}:${normalizedEmail}`;
    const attemptsKey = `otp-attempts:${loginType}:${normalizedEmail}`;

    const storedHashedOtp = await redisClient.get(otpKey);

    if (!storedHashedOtp) {
        throw new AppError("OTP expired or not found", 400);
    }

    const hashedOtp = crypto
        .createHash("sha256")
        .update(otp.trim())
        .digest("hex");

    const isOtpValid =
        hashedOtp.length === storedHashedOtp.length &&
        crypto.timingSafeEqual(Buffer.from(hashedOtp), Buffer.from(storedHashedOtp));

    if (!isOtpValid) {
        const attempts = await redisClient.incr(attemptsKey);
        if (attempts === 1) {
            await redisClient.expire(attemptsKey, OTP_TTL_SECONDS);
        }
        if (attempts >= MAX_OTP_ATTEMPTS) {
            await Promise.all([
                redisClient.del(otpKey),
                redisClient.del(attemptsKey),
            ]);
            throw new AppError(OTP_LOCKOUT_MESSAGE, 429);
        }
        throw new AppError("Invalid OTP", 400);
    }

    // OTP is valid -> remove stored OTP and failed attempt counter
    await Promise.all([
        redisClient.del(otpKey),
        redisClient.del(attemptsKey),
    ]);

    // Create temporary password-reset authorization
    const resetToken = crypto.randomBytes(32).toString("hex");

    const hashedResetToken = crypto.createHash("sha256").update(resetToken).digest("hex");

    await redisClient.set(
        `password-reset:${hashedResetToken}`,
        JSON.stringify({
            loginType,
            email: normalizedEmail,
        }),
        {
            EX: OTP_TTL_SECONDS,
        }
    );

    return {
        message: "OTP verified successfully",
        resetToken,
    };
};

export const getMe = async ({ userId, role, companyId }) => {
    if (!userId || !role || !companyId) {
        throw new AppError("User ID, role and company ID are required", 400);
    }

    let user;
    if (role === "admin") {
        user = await Admin.findOne({ _id: userId, companyId }).lean();
    } else if (role === "employee") {
        user = await Employee.findOne({ _id: userId, companyId }).lean();
    } else {
        throw new AppError("Invalid role", 400);
    }

    if (!user) {
        throw new AppError("User not found", 404);
    }

    const response = {
        id: user._id,
        role: user.role,
        companyId: user.companyId,
        name: user.name,
        email: user.email,
    };

    if (role === "employee") {
        if (user.empId) response.empId = user.empId;
        if (user.department) response.department = user.department;
        response.isFirstLogin = user.isFirstLogin;
    }

    return response;
};
