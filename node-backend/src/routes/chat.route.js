import express from "express";

import {
    createChatController,
    getEmployeeChatsController,
    getChatWithMessagesController,
    sendMessageController,
    updateChatTitleController,
    deleteChatController,
} from "../controllers/chat.controller.js";

import { authenticateUser } from "../middleware/auth.middleware.js";
import { chatRateLimiter } from "../middleware/rateLimit.middleware.js";
import { validate } from "../middleware/validate.middleware.js";
import {
    chatIdParamsSchema,
    createChatSchema,
    sendMessageSchema,
    renameChatSchema,
    chatPaginationQuerySchema,
} from "../validators/chat.validator.js";


const router = express.Router();


// Create a new chat
router.post(
    "/",
    authenticateUser,
    validate({ body: createChatSchema }),
    createChatController
);


// Get all chats of logged-in employee
router.get(
    "/",
    authenticateUser,
    validate({ query: chatPaginationQuerySchema }),
    getEmployeeChatsController
);

// Send a message
router.post(
    "/:chatId/message",
    authenticateUser,
    chatRateLimiter,
    validate({ params: chatIdParamsSchema, body: sendMessageSchema }),
    sendMessageController
);

// Rename a chat
router.patch(
    "/:chatId",
    authenticateUser,
    validate({ params: chatIdParamsSchema, body: renameChatSchema }),
    updateChatTitleController
);

// Delete a chat and its messages
router.delete(
    "/:chatId",
    authenticateUser,
    validate({ params: chatIdParamsSchema }),
    deleteChatController
);

// Get one chat with all messages
router.get(
    "/:chatId",
    authenticateUser,
    validate({ params: chatIdParamsSchema, query: chatPaginationQuerySchema }),
    getChatWithMessagesController
);


export default router;