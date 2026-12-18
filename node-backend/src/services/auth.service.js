import crypto from "crypto";

import transporter from "../config/mail.js";
import { envConfig } from "../config/envConfig.js";

import Admin from "../models/admin.schema.js";
import Employee from "../models/employee.schema.js";

import { redisClient } from "../config/redisDB.js";

import { AppError } from "../utils/AppError.js";
import { comparePassword, hashPassword } from "../utils/hash.js";
import { generateAccessToken, generateRefreshToken, verifyRefreshToken } from "../utils/jwt.js";

const normalizeEmail = (email) => email.trim().toLowerCase();

const findUserByLoginType = async (loginType, email) => {
    if (loginType === "admin") {
        return Admin.findOne({ email });
    }
    if (loginType === "employee") {
        return Employee.findOne({ email });
    }
    throw new AppError("Invalid login type", 400);
};

// Sign-Up Admin
export const createAdmin = async (body = {}) => {
    const { company_name, name, email, password } = body || {};

    if (
        typeof name !== "string" || !name.trim() ||
        typeof email !== "string" || !email.trim() ||
        typeof password !== "string" || !password
    ) {
        throw new AppError("Name, email and password are required", 400);
    }

    const normalizedEmail = normalizeEmail(email);
    const existingAdmin = await Admin.findOne({ email: normalizedEmail });

    if (existingAdmin) {
        throw new AppError("Admin already exists", 409);
    }

    const passwordHash = await hashPassword(password);

    let admin;
    try {
        admin = await Admin.create({
            company_name,
            name: name.trim(),
            email: normalizedEmail,
            passwordHash,
            role: "admin",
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

    return {
        message: "Admin created successfully",
        adminId: admin._id,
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

    const payload = {
        userId: user._id,
        role: user.role,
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
        requiresPasswordReset: loginType === "employee" && user.isFirstLogin,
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

    if (loginType === "employee") {
        user.isFirstLogin = false;
    }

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

    // Invalidate old refresh token
    await redisClient.del(`refresh:${decoded.jti}`);

    const payload = {
        userId: decoded.userId,
        role: decoded.role,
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

    const normalizedEmail = normalizeEmail(email);
    const user = await findUserByLoginType(loginType, normalizedEmail);

    if (!user) {
        throw new AppError("User not found", 404);
    }

    if (!user.isActive) {
        throw new AppError("Account is inactive", 403);
    }

    // OTP generation and email sending
    const otp = crypto.randomInt(100000, 1000000).toString();

    const hashedOtp = crypto
        .createHash("sha256")
        .update(otp)
        .digest("hex");

    await redisClient.set(
        `otp:${loginType}:${normalizedEmail}`,
        hashedOtp,
        {
            EX: 10 * 60, // 10 minutes
        }
    );

    // Send the OTP to user's email
    await transporter.sendMail({
        from: envConfig.SMTP_USER,
        to: user.email,
        subject: "Password Reset OTP",
        text: `Your password reset OTP is ${otp}. It is valid for 10 minutes.`,
    });

    return {
        message: "OTP sent successfully",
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
    const storedHashedOtp = await redisClient.get(`otp:${loginType}:${normalizedEmail}`);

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
        throw new AppError("Invalid OTP", 400);
    }

    // OTP is valid -> remove it
    await redisClient.del(`otp:${loginType}:${normalizedEmail}`);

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
            EX: 10 * 60, // 10 minutes
        }
    );

    return {
        message: "OTP verified successfully",
        resetToken,
    };
};

export const getMe = async ({ userId, role }) => {
    if (!userId || !role) {
        throw new AppError("User ID and role are required", 400);
    }

    let user;
    if (role === "admin") {
        user = await Admin.findById(userId).lean();
    } else if (role === "employee") {
        user = await Employee.findById(userId).lean();
    } else {
        throw new AppError("Invalid role", 400);
    }

    if (!user) {
        throw new AppError("User not found", 404);
    }

    const response = {
        id: user._id,
        role: user.role,
        name: user.name,
        email: user.email,
    };

    if (role === "admin") {
        if (user.company_name) response.company_name = user.company_name;
    } else if (role === "employee") {
        if (user.empId) response.empId = user.empId;
        if (user.department) response.department = user.department;
        response.isFirstLogin = user.isFirstLogin;
    }

    return response;
};
