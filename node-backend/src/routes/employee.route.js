import { Router } from "express";

import { envConfig } from "../config/envConfig.js";
import {
    importEmployees,
    createEmployeeController,
    getEmployeesController,
    updateEmployeeStatusController,
} from "../controllers/employee.controller.js";
import { uploadExcel } from "../middleware/upload.middleware.js";
import { authenticateUser, requireAdmin } from "../middleware/auth.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import { AppError } from "../utils/AppError.js";
import {
    createEmployeeSchema,
    listEmployeesQuerySchema,
    employeeIdParamsSchema,
    updateEmployeeStatusSchema,
} from "../validators/employee.validator.js";

const router = Router();

const requireEmployeeImportEnabled = (_req, _res, next) => {
    if (!envConfig.ENABLE_EMPLOYEE_IMPORT) {
        return next(new AppError("Not found", 404));
    }
    next();
};

const handleUploadExcel = (req, res, next) => {
    uploadExcel(req, res, (err) => {
        if (err) {
            if (err.code === "LIMIT_FILE_SIZE") {
                return next(new AppError("Excel file exceeds maximum size of 2 MB", 413));
            }
            return next(err instanceof AppError ? err : new AppError(err.message || "File upload error", 400));
        }
        next();
    });
};

// Keep bulk import behind ENABLE_EMPLOYEE_IMPORT (404 before Multer when disabled;
// auth + admin enforced before Multer when enabled)
router.post(
    "/import",
    requireEmployeeImportEnabled,
    authenticateUser,
    requireAdmin,
    handleUploadExcel,
    importEmployees
);

router.use(authenticateUser, requireAdmin);

router.get("/", validate({ query: listEmployeesQuerySchema }), getEmployeesController);

router.post("/", validate({ body: createEmployeeSchema }), createEmployeeController);

router.patch(
    "/:id/status",
    validate({ params: employeeIdParamsSchema, body: updateEmployeeStatusSchema }),
    updateEmployeeStatusController
);

export default router;
