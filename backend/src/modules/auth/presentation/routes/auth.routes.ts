import { Router } from "express";

import {
    AuthController,
} from "../controllers/auth.controller.js";

import {
    registerSchema,
} from "../validators/register.validator.js";

import {
    loginSchema,
} from "../validators/login.validator.js";

import {
    changePasswordSchema,
} from "../validators/change-password.validator.js";

import {
    validateRequest,
} from "../../../../middleware/request-validation.middleware.js";

import {
    authMiddleware,
} from "../../../../middleware/auth.middleware.js";

import {
    loginRateLimiter,
} from "../../../../middleware/rate-limit.middleware.js";

const router: Router = Router();

const authController = new AuthController();

// ========================================
// Public Routes
// ========================================

// Register staff
router.post(
    "/register/staff",
    validateRequest({
        body: registerSchema,
    }),
    authController.registerStaff
);

// Register student
router.post(
    "/register/student",
    validateRequest({
        body: registerSchema,
    }),
    authController.registerStudent
);

// Login
router.post(
    "/login",
    loginRateLimiter,
    validateRequest({
        body: loginSchema,
    }),
    authController.login
);

// Refresh access token
router.post(
    "/refresh",
    authController.refreshToken
);

// Logout
router.post(
    "/logout",
    authController.logout
);

// ========================================
// Protected Routes
// ========================================

// Get current authenticated user
router.get(
    "/me",
    authMiddleware,
    authController.getCurrentUser
);

// Change password
router.patch(
    "/change-password",
    authMiddleware,
    validateRequest({
        body: changePasswordSchema,
    }),
    authController.changePassword
);

export default router;