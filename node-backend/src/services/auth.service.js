import crypto from "crypto";
import mongoose from "mongoose";

import transporter from "../config/mail.js";
import { envConfig } from "../config/envConfig.js";

import Admin from "../models/admin.schema.js";
import Company from "../models/company.schema.js";
import Employee from "../models/employee.schema.js";

import { redisClient } from "../config/redisDB.js";

import { AppError } from "../utils/AppError.js";
import generatePassword, { buildTempPasswordState } from "../utils/generatePassword.js";
import { comparePassword, hashPassword } from "../utils/hash.js";
import { assertValidNewPassword } from "../utils/passwordPolicy.js";
import {
    generateAccessToken,
    generateRefreshToken,
    isValidSessionVersion,
    verifyRefreshToken,
} from "../utils/jwt.js";
import { sendAdminCredentialsToMail } from "./email.service.js";

const OTP_TTL_SECONDS = 10 * 60;
const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;
const EXPIRED_TEMP_PASSWORD_MESSAGE = "Temporary password has expired. Use Forgot password to set a new password.";

const assertTempPasswordNotExpired = (user, now = Date.now()) => {
    if (!user?.isFirstLogin) {
        return;
    }
    const rawExpiry = user.tempPasswordExpiresAt;
    if (rawExpiry === null || rawExpiry === undefined || rawExpiry === "") {
        throw new AppError(EXPIRED_TEMP_PASSWORD_MESSAGE, 403);
    }
    const expiryMs = rawExpiry instanceof Date ? rawExpiry.getTime() : new Date(rawExpiry).getTime();
    if (!Number.isFinite(expiryMs) || expiryMs <= now) {
        throw new AppError(EXPIRED_TEMP_PASSWORD_MESSAGE, 403);
    }
};
const FORGOT_PASSWORD_GENERIC_MESSAGE = "OTP sent successfully";
const OTP_LOCKOUT_MESSAGE = "Too many attempts. Request a new OTP.";
const AUTH_UNAVAILABLE_MESSAGE = "Authentication service temporarily unavailable";
const INVALID_CREDENTIALS_MESSAGE = "Invalid credentials";
const INVALID_RESET_CREDENTIALS_MESSAGE = "Invalid email or current password";

const GET_DEL_SCRIPT = `
local val = redis.call('GET', KEYS[1])
if val then
    redis.call('DEL', KEYS[1])
end
return val
`;

const VERIFY_OTP_SCRIPT = `
local stored = redis.call('GET', KEYS[1])
if not stored then
    return 'MISSING'
end
local sep = string.find(stored, ':', 1, true)
if not sep then
    return 'INVALID_FORMAT'
end
local storedChallengeId = string.sub(stored, 1, sep - 1)
local storedHash = string.sub(stored, sep + 1)
local suppliedHash = ARGV[1]
local maxAttempts = tonumber(ARGV[2])
local ttlSeconds = tonumber(ARGV[3])
local expectedChallengeId = ARGV[4]

if expectedChallengeId and expectedChallengeId ~= '' and storedChallengeId ~= expectedChallengeId then
    return 'CHALLENGE_MISMATCH'
end

local isMatch = (#storedHash == #suppliedHash)
local diff = 0
if isMatch then
    for i = 1, #storedHash do
        if string.byte(storedHash, i) ~= string.byte(suppliedHash, i) then
            diff = diff + 1
        end
    end
    isMatch = (diff == 0)
end

if isMatch then
    if redis.call('GET', KEYS[1]) == stored then
        redis.call('DEL', KEYS[1])
    end
    redis.call('DEL', KEYS[2])
    return 'OK'
end

local attempts = redis.call('INCR', KEYS[2])
if attempts == 1 or redis.call('TTL', KEYS[2]) < 0 then
    redis.call('EXPIRE', KEYS[2], ttlSeconds)
end

if attempts >= maxAttempts then
    local current = redis.call('GET', KEYS[1])
    if current then
        local csep = string.find(current, ':', 1, true)
        local currentChallengeId = csep and string.sub(current, 1, csep - 1) or ''
        if currentChallengeId == storedChallengeId then
            redis.call('DEL', KEYS[1])
        end
    end
    redis.call('DEL', KEYS[2])
    return 'LOCKED'
end

return 'INVALID'
`;

let dummyPasswordHashPromise = null;
const getDummyPasswordHash = () => {
    if (!dummyPasswordHashPromise) {
        dummyPasswordHashPromise = hashPassword(crypto.randomBytes(32).toString("hex"));
    }
    return dummyPasswordHashPromise;
};

const runRedis = async (operation) => {
    if (!redisClient || (typeof redisClient.isReady === "boolean" && !redisClient.isReady)) {
        throw new AppError(AUTH_UNAVAILABLE_MESSAGE, 503);
    }
    try {
        return await operation();
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }
        console.error("Redis error during authentication flow:", error?.name || "Error");
        throw new AppError(AUTH_UNAVAILABLE_MESSAGE, 503);
    }
};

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

    let admin;
    try {
        admin = await Admin.create({
            companyId,
            name: trimmedName,
            email,
            passwordHash,
            role: "admin",
            ...buildTempPasswordState(),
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

    const passwordHashToCheck = user?.passwordHash || (await getDummyPasswordHash());
    const isPasswordValid = await comparePassword(password, passwordHashToCheck);

    if (!user) {
        console.warn(`Login rejected (${loginType}): unknown account`);
        throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401);
    }

    if (!isPasswordValid) {
        console.warn(`Login rejected (${loginType}): wrong password`);
        throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401);
    }

    if (!user.isActive) {
        console.warn(`Login rejected (${loginType}): inactive account`);
        throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401);
    }

    assertTempPasswordNotExpired(user);

    if (!user.companyId) {
        throw new AppError("Account is missing company assignment", 403);
    }

    if (user.isFirstLogin) {
        return {
            requiresPasswordReset: true,
            role: user.role,
        };
    }

    const payload = {
        userId: user._id,
        role: user.role,
        companyId: user.companyId.toString(),
        sv: user.sessionVersion ?? 0,
    };

    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    const decodedRefreshToken = verifyRefreshToken(refreshToken);

    await runRedis(() =>
        redisClient.set(
            `refresh:${decodedRefreshToken.jti}`,
            user._id.toString(),
            {
                EX: 7 * 24 * 60 * 60, // 7 days
            }
        )
    );

    return {
        accessToken,
        refreshToken,
        requiresPasswordReset: false,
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

    assertValidNewPassword(newPassword);

    const normalizedEmail = normalizeEmail(email);
    let user;

    // Forgot-password reset (consume reset grant atomically BEFORE comparing email/loginType or updating DB)
    if (resetToken) {
        if (typeof resetToken !== "string") {
            throw new AppError("Invalid reset token", 401);
        }

        const hashedResetToken = crypto
            .createHash("sha256")
            .update(resetToken)
            .digest("hex");

        const resetData = await runRedis(() =>
            redisClient.eval(GET_DEL_SCRIPT, {
                keys: [`password-reset:${hashedResetToken}`],
                arguments: [],
            })
        );

        if (!resetData) {
            throw new AppError("Invalid or expired reset token", 401);
        }

        let parsedData;
        try {
            parsedData = JSON.parse(resetData);
        } catch {
            throw new AppError("Invalid reset token", 401);
        }

        if (parsedData?.loginType !== loginType || parsedData?.email !== normalizedEmail) {
            throw new AppError("Invalid reset token", 401);
        }

        user = await findUserByLoginType(loginType, normalizedEmail);
        if (!user || !user.isActive) {
            throw new AppError("Invalid or expired reset token", 401);
        }

        if (await comparePassword(newPassword, user.passwordHash)) {
            throw new AppError("New password must be different from current password", 400);
        }
    } else {
        // First-login / current-password reset (generic error prevents account enumeration)
        if (typeof currentPassword !== "string") {
            throw new AppError("Invalid current password", 400);
        }

        user = await findUserByLoginType(loginType, normalizedEmail);
        const passwordHashToCheck = user?.passwordHash || (await getDummyPasswordHash());
        const isPasswordValid = await comparePassword(currentPassword, passwordHashToCheck);

        if (!user || !isPasswordValid || !user.isActive) {
            throw new AppError(INVALID_RESET_CREDENTIALS_MESSAGE, 401);
        }

        assertTempPasswordNotExpired(user);

        if (newPassword === currentPassword) {
            throw new AppError("New password must be different from current password", 400);
        }
    }

    const newPasswordHash = await hashPassword(newPassword);
    const Model = loginType === "admin" ? Admin : Employee;

    const updatedUser = await Model.findOneAndUpdate(
        { _id: user._id, isActive: true },
        {
            $set: {
                passwordHash: newPasswordHash,
                isFirstLogin: false,
                tempPasswordExpiresAt: null,
            },
            $inc: {
                sessionVersion: 1,
            },
        },
        { new: true }
    );

    if (!updatedUser) {
        throw new AppError(
            resetToken ? "Invalid or expired reset token" : INVALID_RESET_CREDENTIALS_MESSAGE,
            401
        );
    }

    return {
        isFirstLogin: updatedUser.isFirstLogin,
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

    const rawCompanyId = typeof decoded?.companyId === "string" ? decoded.companyId.trim() : "";
    const rawUserId =
        typeof decoded?.userId === "string"
            ? decoded.userId.trim()
            : decoded?.userId
                ? String(decoded.userId).trim()
                : "";
    const role = decoded?.role;

    if (
        !rawCompanyId ||
        !rawUserId ||
        !decoded?.jti ||
        (role !== "admin" && role !== "employee") ||
        !isValidSessionVersion(decoded?.sv) ||
        !mongoose.isValidObjectId(rawCompanyId) ||
        !mongoose.isValidObjectId(rawUserId)
    ) {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    // Consume the old refresh token atomically so concurrent requests cannot both succeed
    const storedUserId = await runRedis(() =>
        redisClient.eval(GET_DEL_SCRIPT, {
            keys: [`refresh:${decoded.jti}`],
            arguments: [],
        })
    );

    if (!storedUserId) {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    if (storedUserId !== rawUserId) {
        throw new AppError("Invalid refresh token", 401);
    }

    const Model = role === "admin" ? Admin : Employee;
    let user;
    let company;
    try {
        [user, company] = await Promise.all([
            Model.findOne({ _id: rawUserId, companyId: rawCompanyId }),
            Company.findById(rawCompanyId),
        ]);
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }
        throw new AppError(AUTH_UNAVAILABLE_MESSAGE, 503);
    }

    const currentSessionVersion = user?.sessionVersion ?? 0;
    if (
        !user ||
        user.isActive === false ||
        user.isFirstLogin === true ||
        decoded.sv !== currentSessionVersion ||
        !company ||
        company.isActive === false
    ) {
        throw new AppError("Invalid or expired refresh token", 401);
    }

    const payload = {
        userId: user._id,
        role: user.role,
        companyId: user.companyId.toString(),
        sv: currentSessionVersion,
    };

    const accessToken = generateAccessToken(payload);
    const newRefreshToken = generateRefreshToken(payload);

    const newDecoded = verifyRefreshToken(newRefreshToken);

    await runRedis(() =>
        redisClient.set(
            `refresh:${newDecoded.jti}`,
            user._id.toString(),
            {
                EX: 7 * 24 * 60 * 60,
            }
        )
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
    const cooldownAcquired = await runRedis(() =>
        redisClient.set(cooldownKey, "1", {
            NX: true,
            EX: OTP_COOLDOWN_SECONDS,
        })
    );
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

    // OTP generation and email sending (includes random challengeId so stale verifications cannot delete a newer OTP)
    const otp = crypto.randomInt(100000, 1000000).toString();
    const challengeId = crypto.randomBytes(16).toString("hex");

    const hashedOtp = crypto
        .createHash("sha256")
        .update(otp)
        .digest("hex");

    await runRedis(async () => {
        await redisClient.set(otpKey, `${challengeId}:${hashedOtp}`, {
            EX: OTP_TTL_SECONDS,
        });
        await redisClient.del(attemptsKey);
    });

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
    const { loginType, email, otp, challengeId } = body || {};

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
    const expectedChallengeId = typeof challengeId === "string" ? challengeId.trim() : "";

    const hashedOtp = crypto
        .createHash("sha256")
        .update(otp.trim())
        .digest("hex");

    const outcome = await runRedis(() =>
        redisClient.eval(VERIFY_OTP_SCRIPT, {
            keys: [otpKey, attemptsKey],
            arguments: [
                hashedOtp,
                String(MAX_OTP_ATTEMPTS),
                String(OTP_TTL_SECONDS),
                expectedChallengeId,
            ],
        })
    );

    if (outcome === "MISSING" || outcome === "CHALLENGE_MISMATCH") {
        throw new AppError("OTP expired or not found", 400);
    }
    if (outcome === "LOCKED") {
        throw new AppError(OTP_LOCKOUT_MESSAGE, 429);
    }
    if (outcome !== "OK") {
        throw new AppError("Invalid OTP", 400);
    }

    // Create temporary password-reset authorization
    const resetToken = crypto.randomBytes(32).toString("hex");

    const hashedResetToken = crypto.createHash("sha256").update(resetToken).digest("hex");

    await runRedis(() =>
        redisClient.set(
            `password-reset:${hashedResetToken}`,
            JSON.stringify({
                loginType,
                email: normalizedEmail,
            }),
            {
                EX: OTP_TTL_SECONDS,
            }
        )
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
