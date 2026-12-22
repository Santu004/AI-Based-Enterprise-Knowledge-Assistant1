import crypto from "crypto";
import mongoose from "mongoose";

import { redisClient } from "../config/redisDB.js";
import Chat from "../models/chat.schema.js";
import Message from "../models/messages.schema.js";
import { AppError } from "../utils/AppError.js";
import { queryAI } from "./ai.service.js";
import { assertDocumentReadable } from "./document.service.js";

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;
const MAX_HISTORY_MESSAGES = 6;
const HISTORY_FETCH_LIMIT = 20;

export const CHAT_LOCK_TTL_SECONDS = 90;

const RELEASE_CHAT_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0
`;

const acquireChatLock = async (chatId, requestId = null) => {
    const lockKey = `chat-lock:${chatId}`;
    const ownerToken = crypto.randomUUID();

    if (!redisClient.isReady) {
        console.error("Chat lock unavailable (Redis not ready):", {
            chatId: String(chatId),
            requestId,
        });
        throw new AppError("Chat service temporarily unavailable. Please try again.", 503);
    }

    let acquired;
    try {
        acquired = await redisClient.set(lockKey, ownerToken, {
            NX: true,
            EX: CHAT_LOCK_TTL_SECONDS,
        });
    } catch (error) {
        console.error("Failed to acquire chat lock:", {
            chatId: String(chatId),
            requestId,
            errorType: error?.name || "Error",
        });
        throw new AppError("Chat service temporarily unavailable. Please try again.", 503);
    }

    if (!acquired) {
        throw new AppError("A reply is already being generated", 409);
    }

    return { lockKey, ownerToken };
};

const releaseChatLock = async (lock, requestId = null) => {
    if (!lock) {
        return;
    }

    try {
        await redisClient.eval(RELEASE_CHAT_LOCK_SCRIPT, {
            keys: [lock.lockKey],
            arguments: [lock.ownerToken],
        });
    } catch (error) {
        console.error("Failed to release chat lock:", {
            chatId: lock.lockKey,
            requestId,
            errorType: error?.name || "Error",
        });
    }
};

const updateChatMetadataSafely = async ({
    chatId,
    employeeId,
    companyId,
    update,
    requestId = null,
}) => {
    try {
        await Chat.findOneAndUpdate(
            { _id: chatId, employeeId, companyId },
            update
        );
    } catch (error) {
        console.error("Chat metadata update failed:", {
            chatId: String(chatId),
            requestId,
            errorType: error?.name || "Error",
        });
    }
};

const parseLimit = (rawLimit) => {
    if (rawLimit === undefined || rawLimit === null || rawLimit === "") {
        return DEFAULT_PAGE_LIMIT;
    }

    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new AppError("Invalid limit parameter", 400);
    }

    return Math.min(parsed, MAX_PAGE_LIMIT);
};

const buildBeforeFilter = async ({ before, dateField, Model, baseQuery }) => {
    if (before === undefined || before === null || before === "") {
        return {};
    }

    if (typeof before !== "string") {
        throw new AppError("Invalid before cursor", 400);
    }

    if (mongoose.isValidObjectId(before)) {
        const cursorDoc = await Model.findOne({ ...baseQuery, _id: before })
            .select(`_id ${dateField}`)
            .lean();

        if (cursorDoc && cursorDoc[dateField]) {
            return {
                $or: [
                    { [dateField]: { $lt: cursorDoc[dateField] } },
                    { [dateField]: cursorDoc[dateField], _id: { $lt: cursorDoc._id } },
                ],
            };
        }

        return { _id: { $lt: new mongoose.Types.ObjectId(before) } };
    }

    const parsedTimestamp = Date.parse(before);
    if (!Number.isNaN(parsedTimestamp)) {
        return { [dateField]: { $lt: new Date(parsedTimestamp) } };
    }

    throw new AppError("Invalid before cursor", 400);
};

const buildAutoTitle = (question) => {
    const collapsed = question.replace(/\s+/g, " ").trim();
    if (collapsed.length <= 60) {
        return collapsed;
    }
    return `${collapsed.slice(0, 57).trimEnd()}...`;
};

const assertValidCompanyId = (companyId) => {
    if (!companyId || !mongoose.isValidObjectId(companyId)) {
        throw new AppError("Invalid company ID", 400);
    }
};

// Create a new chat
export const createChat = async (
    employeeId,
    companyId,
    title = "New Chat",
    documentId = null
) => {
    if (!employeeId) {
        throw new AppError("Employee ID is required", 400);
    }

    if (!mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Invalid employee ID", 400);
    }

    assertValidCompanyId(companyId);

    if (documentId) {
        if (!mongoose.isValidObjectId(documentId)) {
            throw new AppError("Invalid document ID", 400);
        }

        await assertDocumentReadable({ documentId, companyId });
    }

    const chat = await Chat.create({
        companyId,
        employeeId,
        title,
        documentId,
    });

    return chat;
};

// Get all chats belonging to an employee within their company (cursor-paginated by updatedAt / _id)
export const getEmployeeChats = async (employeeId, companyId, { limit, before } = {}) => {
    if (!employeeId) {
        throw new AppError("Employee ID is required", 400);
    }

    if (!mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Invalid employee ID", 400);
    }

    assertValidCompanyId(companyId);

    const parsedLimit = parseLimit(limit);
    const baseQuery = { employeeId, companyId };
    const beforeFilter = await buildBeforeFilter({
        before,
        dateField: "updatedAt",
        Model: Chat,
        baseQuery,
    });

    const fetched = await Chat.find({
        ...baseQuery,
        ...beforeFilter,
    })
        .sort({ updatedAt: -1, _id: -1 })
        .limit(parsedLimit + 1)
        .lean();

    const hasMore = fetched.length > parsedLimit;
    const chats = hasMore ? fetched.slice(0, parsedLimit) : fetched;
    const nextCursor = hasMore && chats.length > 0
        ? chats[chats.length - 1]._id.toString()
        : null;

    return {
        chats,
        pagination: {
            limit: parsedLimit,
            hasMore,
            nextCursor,
        },
    };
};

// Get one chat belonging to the employee within their company
export const getChatById = async (chatId, employeeId, companyId) => {
    if (!chatId) {
        throw new AppError("Chat ID is required", 400);
    }

    if (!mongoose.isValidObjectId(chatId)) {
        throw new AppError("Invalid chat ID", 400);
    }

    if (!employeeId) {
        throw new AppError("Employee ID is required", 400);
    }

    if (!mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Invalid employee ID", 400);
    }

    assertValidCompanyId(companyId);

    const chat = await Chat.findOne({
        _id: chatId,
        employeeId,
        companyId,
    }).lean();

    if (!chat) {
        throw new AppError("Chat not found", 404);
    }

    return chat;
};

// Rename a chat belonging to the user and company
export const updateChatTitle = async (chatId, employeeId, companyId, title) => {
    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
        throw new AppError("Chat not found", 404);
    }

    if (!employeeId || !mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Invalid employee ID", 400);
    }

    assertValidCompanyId(companyId);

    if (typeof title !== "string") {
        throw new AppError("Chat title must be between 1 and 120 characters", 400);
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle || trimmedTitle.length > 120) {
        throw new AppError("Chat title must be between 1 and 120 characters", 400);
    }

    const updatedChat = await Chat.findOneAndUpdate(
        {
            _id: chatId,
            employeeId,
            companyId,
        },
        {
            title: trimmedTitle,
            $currentDate: { updatedAt: true },
        },
        { new: true }
    ).lean();

    if (!updatedChat) {
        throw new AppError("Chat not found", 404);
    }

    return updatedChat;
};

// Delete a chat belonging to the user and company along with its messages
export const deleteChat = async (chatId, employeeId, companyId) => {
    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
        throw new AppError("Chat not found", 404);
    }

    if (!employeeId || !mongoose.isValidObjectId(employeeId)) {
        throw new AppError("Invalid employee ID", 400);
    }

    assertValidCompanyId(companyId);

    const deletedChat = await Chat.findOneAndDelete({
        _id: chatId,
        employeeId,
        companyId,
    }).lean();

    if (!deletedChat) {
        throw new AppError("Chat not found", 404);
    }

    await Message.deleteMany({ chatId });

    return {
        message: "Chat deleted successfully",
        chatId: deletedChat._id,
    };
};

// Get a chat along with cursor-paginated messages (newest page returned oldest -> newest)
export const getChatWithMessages = async (
    chatId,
    employeeId,
    companyId,
    { limit, before } = {}
) => {
    const chat = await getChatById(chatId, employeeId, companyId);

    const parsedLimit = parseLimit(limit);
    const baseQuery = { chatId };
    const beforeFilter = await buildBeforeFilter({
        before,
        dateField: "createdAt",
        Model: Message,
        baseQuery,
    });

    const fetched = await Message.find({
        ...baseQuery,
        ...beforeFilter,
    })
        .sort({ createdAt: -1, _id: -1 })
        .limit(parsedLimit + 1)
        .lean();

    const hasMore = fetched.length > parsedLimit;
    const sliced = hasMore ? fetched.slice(0, parsedLimit) : fetched;
    const messages = sliced.reverse();
    const nextCursor = hasMore && messages.length > 0
        ? messages[0]._id.toString()
        : null;

    return {
        chat,
        messages,
        pagination: {
            limit: parsedLimit,
            hasMore,
            nextCursor,
        },
    };
};

// Get recent completed (user + assistant ok) message pairs for AI context
export const getPreviousMessages = async (chatId) => {
    if (!chatId) {
        throw new AppError("Chat ID is required", 400);
    }

    if (!mongoose.isValidObjectId(chatId)) {
        throw new AppError("Invalid chat ID", 400);
    }

    const recentMessages = await Message.find({ chatId })
        .sort({ createdAt: -1, _id: -1 })
        .limit(HISTORY_FETCH_LIMIT)
        .lean();

    const chronological = recentMessages.reverse();
    const completed = [];
    let pendingUser = null;

    for (const msg of chronological) {
        if (msg.role === "user") {
            // Any earlier user message without a successful assistant reply is dropped
            pendingUser = msg.status === "failed" ? null : msg;
        } else if (msg.role === "assistant") {
            if (msg.status !== "failed" && pendingUser) {
                completed.push(pendingUser, msg);
            }
            pendingUser = null;
        }
    }

    return completed.slice(-MAX_HISTORY_MESSAGES);
};

export const sendMessage = async (
    chatId,
    employeeId,
    companyId,
    content,
    documentId = null,
    requestId = null
) => {
    // 1. Verify chat exists and belongs to employee and company
    const chat = await getChatById(chatId, employeeId, companyId);

    // 2. Validate message
    if (typeof content !== "string") {
        throw new AppError("Message must be a string", 400);
    }

    const messageContent = content.trim();

    if (!messageContent) {
        throw new AppError("Message cannot be empty", 400);
    }

    // 2b. Validate per-message override documentId OR chat's pinned documentId before saving/querying
    let targetDocumentId = null;
    const hasMessageDocumentId =
        documentId !== undefined &&
        documentId !== null &&
        !(typeof documentId === "string" && !documentId.trim());

    if (hasMessageDocumentId) {
        const readableDoc = await assertDocumentReadable({
            documentId,
            companyId,
        });
        targetDocumentId = readableDoc._id;
    } else if (chat.documentId) {
        const readableDoc = await assertDocumentReadable({
            documentId: chat.documentId,
            companyId,
        });
        targetDocumentId = readableDoc._id;
    }

    // 2c. Acquire per-chat in-flight lock (90s TTL) before reading history, saving message, or querying AI
    const chatLock = await acquireChatLock(chatId, requestId);

    try {
        // 3. Get previous completed turns BEFORE saving the current user message
        const previousMessages = await getPreviousMessages(chatId);
        const anyExistingMessage = previousMessages.length > 0
            ? true
            : Boolean(await Message.exists({ chatId }));

        // 4. Convert MongoDB messages into the format expected by the Python AI service
        const chatHistory = previousMessages.map((message) => ({
            role: message.role,
            content: message.content,
        }));

        // 5. Save current user message
        const userMessage = await Message.create({
            chatId,
            role: "user",
            content: messageContent,
            status: "ok",
        });

        // 6. Auto-title chat on first message if title is still default/empty
        const isDefaultTitle = !chat.title || chat.title.trim() === "" || chat.title.trim() === "New Chat";
        if (!anyExistingMessage && isDefaultTitle) {
            await updateChatMetadataSafely({
                chatId,
                employeeId,
                companyId,
                update: {
                    title: buildAutoTitle(messageContent),
                    $currentDate: { updatedAt: true },
                },
                requestId,
            });
        }

        let assistantMessage;
        try {
            // 7. Ask the AI service (strictly scoped by companyId from JWT)
            const aiResponse = await queryAI({
                question: messageContent,
                companyId: String(companyId),
                documentId: targetDocumentId ? String(targetDocumentId) : null,
                chatHistory,
                requestId,
            });

            // 8. Validate AI response
            if (
                !aiResponse ||
                typeof aiResponse.answer !== "string" ||
                !aiResponse.answer.trim()
            ) {
                throw new Error("AI service returned an invalid response");
            }

            // 9. Save assistant message
            assistantMessage = await Message.create({
                chatId,
                role: "assistant",
                content: aiResponse.answer,
                sources: Array.isArray(aiResponse.sources) ? aiResponse.sources : [],
                status: "ok",
            });
        } catch (error) {
            console.error("AI message processing failed:", {
                chatId: String(chatId),
                requestId,
                errorType: error?.name || "Error",
                statusCode: error?.statusCode || null,
            });

            assistantMessage = await Message.create({
                chatId,
                role: "assistant",
                content: "Unable to generate a response right now. Please retry.",
                sources: [],
                status: "failed",
            });
        }

        // 10. Update chat timestamp outside the AI-turn try/catch so metadata errors never emit a second reply
        await updateChatMetadataSafely({
            chatId,
            employeeId,
            companyId,
            update: {
                $currentDate: { updatedAt: true },
            },
            requestId,
        });

        return {
            userMessage,
            assistantMessage,
        };
    } finally {
        await releaseChatLock(chatLock, requestId);
    }
};
