import apiClient from "./client.js";

export const createChat = async (payload = {}) => {
  const { data } = await apiClient.post("/chats", payload);
  return data;
};

export const listChats = async (params = {}) => {
  const { data } = await apiClient.get("/chats", { params });
  return data;
};

export const getChat = async (chatId, params = {}) => {
  const { data } = await apiClient.get(`/chats/${encodeURIComponent(chatId)}`, {
    params,
  });
  return data;
};

export const sendMessage = async (chatId, payload) => {
  const { data } = await apiClient.post(
    `/chats/${encodeURIComponent(chatId)}/message`,
    payload
  );
  return data;
};

export const renameChat = async (chatId, payload) => {
  const { data } = await apiClient.patch(
    `/chats/${encodeURIComponent(chatId)}`,
    payload
  );
  return data;
};

export const deleteChat = async (chatId) => {
  const { data } = await apiClient.delete(
    `/chats/${encodeURIComponent(chatId)}`
  );
  return data;
};
