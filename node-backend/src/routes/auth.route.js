import { Router } from "express";
import {
    adminLogin,
    employeeLogin,
    adminResetPassword,
    employeeResetPassword,
    refreshAccessToken,
    logout,
    adminForgotPassword,
    employeeForgotPassword,
    adminVerifyOtp,
    employeeVerifyOtp,
    signupAdmin,
    createAdminInCompanyController,
    getMeController,
} from "../controllers/auth.controller.js";
import {
    authenticateUser,
    requireAdmin,
    requireAdminSignupKey,
} from "../middleware/auth.middleware.js";
import {
    loginRateLimiter,
    otpAndResetRateLimiter,
} from "../middleware/rateLimit.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
    adminSignupSchema,
    adminCreateSchema,
    loginSchema,
    forgotPasswordSchema,
    verifyOtpSchema,
    resetPasswordSchema,
} from "../validators/auth.validator.js";

const router = Router();

// Get Current User Profile
router.get("/me", authenticateUser, getMeController);

// Admin Sign Up (owner-only signup key)
router.post("/admin/signup", loginRateLimiter, requireAdminSignupKey, validate({ body: adminSignupSchema }), signupAdmin);

// Create additional Admin inside caller's own company
router.post("/admin/create", authenticateUser, requireAdmin, validate({ body: adminCreateSchema }), createAdminInCompanyController);

// Admin Login
router.post("/admin/login", loginRateLimiter, validate({ body: loginSchema }), adminLogin);

// Admin Reset Password
router.post("/admin/reset-password", otpAndResetRateLimiter, validate({ body: resetPasswordSchema }), adminResetPassword);

// Admin Refresh Access Token
router.post("/admin/refresh", refreshAccessToken);

// Admin Logout
router.post("/admin/logout", logout);

// Admin Forgot Password
router.post("/admin/forgot-password", otpAndResetRateLimiter, validate({ body: forgotPasswordSchema }), adminForgotPassword);

// Admin Verify OTP
router.post("/admin/verify-otp", otpAndResetRateLimiter, validate({ body: verifyOtpSchema }), adminVerifyOtp);

// Employee Login
router.post("/employee/login", loginRateLimiter, validate({ body: loginSchema }), employeeLogin);

// Employee Reset Password
router.post("/employee/reset-password", otpAndResetRateLimiter, validate({ body: resetPasswordSchema }), employeeResetPassword);

// Employee Refresh Access Token
router.post("/employee/refresh", refreshAccessToken);

// Employee Logout
router.post("/employee/logout", logout);

// Employee Forgot Password
router.post("/employee/forgot-password", otpAndResetRateLimiter, validate({ body: forgotPasswordSchema }), employeeForgotPassword);

// Employee Verify OTP
router.post("/employee/verify-otp", otpAndResetRateLimiter, validate({ body: verifyOtpSchema }), employeeVerifyOtp);

export default router;
