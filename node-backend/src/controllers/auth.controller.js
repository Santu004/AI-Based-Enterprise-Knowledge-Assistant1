import {
    createAdmin,
    createAdminInCompany,
    loginUser,
    resetUserPassword,
    refreshUserAccessToken,
    logoutUser,
    forgotPassword as forgotPasswordService,
    verifyOtp as verifyOtpService,
    getMe,
} from "../services/auth.service.js";

const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
};

const getSafeBody = (req) => (req.body && typeof req.body === "object" ? req.body : {});

const createLoginHandler = (loginType) => async (req, res, next) => {
    try {
        const result = await loginUser({ ...getSafeBody(req), loginType });

        if (result.requiresPasswordReset) {
            return res.status(200).json({
                message: "Password reset required before continuing.",
                requiresPasswordReset: true,
                role: result.role,
            });
        }

        res.cookie("accessToken", result.accessToken, {
            ...cookieOptions,
            maxAge: 15 * 60 * 1000,
        });

        res.cookie("refreshToken", result.refreshToken, {
            ...cookieOptions,
            maxAge: 7 * 24 * 60 * 60 * 1000,
        });

        return res.status(200).json({
            message: "Login Successfully...",
            requiresPasswordReset: false,
            role: result.role,
        });
    } catch (error) {
        next(error);
    }
};

const createResetPasswordHandler = (loginType) => async (req, res, next) => {
    try {
        const result = await resetUserPassword({ ...getSafeBody(req), loginType });

        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};

const createForgotPasswordHandler = (loginType) => async (req, res, next) => {
    try {
        const result = await forgotPasswordService({ ...getSafeBody(req), loginType });

        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};

const createVerifyOtpHandler = (loginType) => async (req, res, next) => {
    try {
        const result = await verifyOtpService({ ...getSafeBody(req), loginType });

        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};

export const signupAdmin = async (req, res, next) => {
    try {
        const result = await createAdmin(getSafeBody(req));

        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
};

export const createAdminInCompanyController = async (req, res, next) => {
    try {
        const result = await createAdminInCompany(getSafeBody(req), req.user.companyId);

        res.status(201).json(result);
    } catch (error) {
        next(error);
    }
};

export const adminLogin = createLoginHandler("admin");
export const employeeLogin = createLoginHandler("employee");

export const adminResetPassword = createResetPasswordHandler("admin");
export const employeeResetPassword = createResetPasswordHandler("employee");

export const adminForgotPassword = createForgotPasswordHandler("admin");
export const employeeForgotPassword = createForgotPasswordHandler("employee");

export const adminVerifyOtp = createVerifyOtpHandler("admin");
export const employeeVerifyOtp = createVerifyOtpHandler("employee");

export const refreshAccessToken = async (req, res, next) => {
    try {
        const refreshToken = req.cookies?.refreshToken;

        const result = await refreshUserAccessToken({
            refreshToken,
        });

        res.cookie("accessToken", result.accessToken, {
            ...cookieOptions,
            maxAge: 15 * 60 * 1000,
        });

        res.cookie("refreshToken", result.refreshToken, {
            ...cookieOptions,
            maxAge: 7 * 24 * 60 * 60 * 1000,
        });

        res.status(200).json({
            message: "Access token refreshed",
        });
    } catch (error) {
        next(error);
    }
};

export const logout = async (req, res, next) => {
    try {
        const refreshToken = req.cookies?.refreshToken;

        await logoutUser({
            refreshToken,
        });

        res.clearCookie("accessToken", cookieOptions);
        res.clearCookie("refreshToken", cookieOptions);

        res.status(200).json({
            message: "Logged out successfully",
        });
    } catch (error) {
        next(error);
    }
};

export const getMeController = async (req, res, next) => {
    try {
        const result = await getMe({
            userId: req.user.userId,
            role: req.user.role,
            companyId: req.user.companyId,
        });

        res.status(200).json(result);
    } catch (error) {
        next(error);
    }
};
