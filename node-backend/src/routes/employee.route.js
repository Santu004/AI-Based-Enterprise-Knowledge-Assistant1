import { Router } from "express";

import {
    importEmployees,
    createEmployeeController
} from "../controllers/employee.controller.js";
import { uploadExcel } from "../middleware/upload.middleware.js";
import { authenticateUser } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";

const router = Router();

router.use(authenticateUser, requireRole("admin"));

router.post("/", createEmployeeController);

router.post("/import", uploadExcel, importEmployees);

export default router;