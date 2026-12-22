import { AppError } from "../utils/AppError.js";
import {
    createChat,
    getEmployeeChats,
    getChatWithMessages,
    sendMessage,
    updateChatTitle,
    deleteChat,
} from "../services/chat.service.js";

// Create a new chat
export const createChatController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        const { title, documentId } = req.body || {};

        const chatTitle =
            typeof title === "string" && title.trim()
                ? title.trim()
                : "New Chat";

        if (
            documentId !== undefined &&
            documentId !== null &&
            typeof documentId !== "string"
        ) {
            throw new AppError("Invalid document ID", 400);
        }

        const chat = await createChat(
            employeeId,
            companyId,
            chatTitle,
            documentId || null
        );

        return res.status(201).json({
            success: true,
            message: "Chat created successfully",
            chat,
        });
    } catch (error) {
        next(error);
    }
};

// Get all chats of the logged-in employee
export const getEmployeeChatsController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        const result = await getEmployeeChats(employeeId, companyId, {
            limit: req.query.limit,
            before: req.query.before,
        });

        return res.status(200).json({
            success: true,
            chats: result.chats,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Get one chat with paginated messages
export const getChatWithMessagesController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;
        const { chatId } = req.params;

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        if (!chatId) {
            throw new AppError("Chat ID is required", 400);
        }

        const result = await getChatWithMessages(chatId, employeeId, companyId, {
            limit: req.query.limit,
            before: req.query.before,
        });

        return res.status(200).json({
            success: true,
            chat: result.chat,
            messages: result.messages,
            pagination: result.pagination,
        });
    } catch (error) {
        next(error);
    }
};

// Send a message in a chat 
export const sendMessageController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;
        const { chatId } = req.params;
        const { content, documentId } = req.body || {};

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        if (!chatId) {
            throw new AppError("Chat ID is required", 400);
        }

        if (typeof content !== "string") {
            throw new AppError("Message must be a string", 400);
        }

        if (!content.trim()) {
            throw new AppError("Message cannot be empty", 400);
        }

        const result = await sendMessage(chatId, employeeId, companyId, content, documentId, req.requestId);

        return res.status(200).json({
            success: true,
            message: result.assistantMessage?.status === "failed"
                ? "Assistant response failed"
                : "Message sent successfully",
            userMessage: result.userMessage,
            assistantMessage: result.assistantMessage,
        });
    } catch (error) {
        next(error);
    }
};

// Rename a chat owned by the logged-in user
export const updateChatTitleController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;
        const { chatId } = req.params;
        const { title } = req.body || {};

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        const chat = await updateChatTitle(chatId, employeeId, companyId, title);

        return res.status(200).json({
            success: true,
            message: "Chat updated successfully",
            chat,
        });
    } catch (error) {
        next(error);
    }
};

// Delete a chat and its associated messages
export const deleteChatController = async (req, res, next) => {
    try {
        const employeeId = req.user?.userId;
        const companyId = req.user?.companyId;
        const { chatId } = req.params;

        if (!employeeId || !companyId) {
            throw new AppError("Authentication required", 401);
        }

        const result = await deleteChat(chatId, employeeId, companyId);

        return res.status(200).json({
            success: true,
            message: result.message,
            chatId: result.chatId,
        });
    } catch (error) {
        next(error);
    }
};
