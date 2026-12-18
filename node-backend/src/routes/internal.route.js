import { Router } from "express";

import { updateDocumentStatusController } from "../controllers/document.controller.js";
import { verifyInternalKey } from "../middleware/internalAuth.middleware.js";

const router = Router();

router.patch("/documents/:id/status", verifyInternalKey, updateDocumentStatusController);

export default router;
