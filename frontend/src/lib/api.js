import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API_BASE = `${BACKEND_URL}/api`;
const TOKEN_KEY = "cineglot-auth-token";

const client = axios.create({
  baseURL: API_BASE,
});

client.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const getStoredToken = () => window.localStorage.getItem(TOKEN_KEY);

export const setAuthToken = (token) => {
  window.localStorage.setItem(TOKEN_KEY, token);
};

export const clearAuthToken = () => {
  window.localStorage.removeItem(TOKEN_KEY);
};

export const resolveMediaUrl = (relativePath) => {
  if (!relativePath) return "";
  if (relativePath.startsWith("http://") || relativePath.startsWith("https://")) return relativePath;
  return `${BACKEND_URL}${relativePath}`;
};

export const registerUser = async (payload) => {
  const response = await client.post("/auth/register", payload);
  return response.data;
};

export const loginUser = async (payload) => {
  const response = await client.post("/auth/login", payload);
  return response.data;
};

export const fetchCurrentUser = async () => {
  const response = await client.get("/auth/me");
  return response.data;
};

export const fetchProjects = async () => {
  const response = await client.get("/projects");
  return response.data;
};

export const uploadProject = async (formData) => {
  const response = await client.post("/projects/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
};

export const fetchProject = async (projectId) => {
  const response = await client.get(`/projects/${projectId}`);
  return response.data;
};

export const translateProject = async (projectId, payload) => {
  const response = await client.post(`/projects/${projectId}/translate`, payload);
  return response.data;
};

export const updateSegment = async (projectId, segmentId, payload) => {
  const response = await client.patch(`/projects/${projectId}/segments/${segmentId}`, payload);
  return response.data;
};

export const fetchVoices = async () => {
  const response = await client.get("/voices");
  return response.data;
};

export const generateVoice = async (projectId, payload) => {
  const response = await client.post(`/projects/${projectId}/voice`, payload);
  return response.data;
};

export const submitLipSync = async (projectId, payload) => {
  const response = await client.post(`/projects/${projectId}/lipsync`, payload);
  return response.data;
};

export const downloadTranslatedSrt = async (projectId) => {
  const response = await client.get(`/projects/${projectId}/export/srt`, { responseType: "blob" });
  return response.data;
};

export const exportSrtDownloadUrl = (projectId) => `${API_BASE}/projects/${projectId}/export/srt`;