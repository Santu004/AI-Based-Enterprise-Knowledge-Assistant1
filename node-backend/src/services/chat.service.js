import mongoose from "mongoose";

import Chat from "../models/chat.schema.js";
import Message from "../models/messages.schema.js";
import Document from "../models/document.schema.js";
import { AppError } from "../utils/AppError.js";
import { queryAI } from "./ai.service.js";

const DEFAULT_PAGE_LIMIT = 20;
const MAX_PAGE_LIMIT = 100;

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

        const document = await Document.findOne({ _id: documentId, companyId });
        if (!document) {
            throw new AppError("Document not found", 404);
        }
        if (document.status !== "completed") {
            throw new AppError("Document is not ready for chat", 400);
        }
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

// Get the previous 5 non-failed messages for AI context
export const getPreviousMessages = async (chatId) => {
    if (!chatId) {
        throw new AppError("Chat ID is required", 400);
    }

    if (!mongoose.isValidObjectId(chatId)) {
        throw new AppError("Invalid chat ID", 400);
    }

    const messages = await Message.find({
        chatId,
        status: { $ne: "failed" },
    })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean();

    return messages.reverse();
};

export const sendMessage = async (
    chatId,
    employeeId,
    companyId,
    content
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

    // 3. Get previous messages BEFORE saving the current user message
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
        await Chat.findOneAndUpdate(
            { _id: chatId, employeeId, companyId },
            {
                title: buildAutoTitle(messageContent),
                $currentDate: { updatedAt: true },
            }
        );
    }

    try {
        // 7. Ask the AI service (strictly scoped by companyId from JWT)
        const aiResponse = await queryAI({
            question: messageContent,
            companyId: String(companyId),
            documentId: chat.documentId || null,
            chatHistory,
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
        const assistantMessage = await Message.create({
            chatId,
            role: "assistant",
            content: aiResponse.answer,
            sources: Array.isArray(aiResponse.sources) ? aiResponse.sources : [],
            status: "ok",
        });

        await Chat.findOneAndUpdate(
            { _id: chatId, employeeId, companyId },
            {
                $currentDate: { updatedAt: true },
            }
        );

        return {
            userMessage,
            assistantMessage,
        };
    } catch (error) {
        console.error("AI message processing failed:", error.message);

        const assistantMessage = await Message.create({
            chatId,
            role: "assistant",
            content: "Unable to generate a response right now. Please retry.",
            sources: [],
            status: "failed",
        });

        await Chat.findOneAndUpdate(
            { _id: chatId, employeeId, companyId },
            {
                $currentDate: { updatedAt: true },
            }
        );

        return {
            userMessage,
            assistantMessage,
        };
    }
};
