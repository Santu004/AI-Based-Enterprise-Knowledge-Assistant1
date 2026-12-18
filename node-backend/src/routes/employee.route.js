import { Router } from "express";

import {
    importEmployees,
    createEmployeeController,
} from "../controllers/employee.controller.js";
import { uploadExcel } from "../middleware/upload.middleware.js";
import { authenticateUser, requireAdmin } from "../middleware/auth.middleware.js";

const router = Router();

router.use(authenticateUser, requireAdmin);

router.post("/", createEmployeeController);

router.post("/import", uploadExcel, importEmployees);

export default router;
