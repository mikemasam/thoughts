import axios, { type InternalAxiosRequestConfig } from "axios";
import { DefaultChatTransport } from "ai";
import { logger } from "../lib/logger";
import { useNotification } from "../components/notification/notification.ctx";

export let ai_transport = new DefaultChatTransport({
  api: "/api/v1/tools/generate/chat",
});

const getAccessToken = () => {
  const token = localStorage.getItem("token");
  if (token) {
    return `Bearer ${token}`;
  }
  return "";
};
const updateAiTransport = () => {
  ai_transport = new DefaultChatTransport({
    api: `${api.defaults.baseURL}/tools/generate/chat`,
    headers: async () => ({
      Authorization: getAccessToken(),
    }),
  });
};
const make_api = (baseURL: string) => {
  return axios.create({
    baseURL: baseURL,
    timeout: 30_000,
    headers: { "Content-Type": "application/json" },
  });
};
//
export let api = make_api("");

//console.log("########################here", )
export async function detectServerAddress() {
  if (import.meta.env.DEV) {
    api.defaults.baseURL = "http://localhost:5626/api/v1";
    return updateAiTransport();
  }
  const self_hosted_url = `${window.location.origin}/api/v1`;
  api.defaults.baseURL = self_hosted_url;
  logger.log(`running on web: ${self_hosted_url}`);
  updateAiTransport();
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    useNotification.getState().start_loading();
    config.headers.Authorization = getAccessToken();
    return config;
  },
  (error) => {
    //console.log("request error", error);
    return {
      success: false,
      message: "Request failed",
      data: null,
      error,
    };
  },
);

api.interceptors.response.use(
  (res) => {
    useNotification.getState().clear_loading();
    const data = res.data;
    //console.log("response - ", data);
    if (data?.status == 401) {
      localStorage.removeItem("token");
      window.location.href = "/";
    }
    return data;
  },
  (error) => {
    useNotification.getState().clear_loading();
    return {
      success: false,
      message: "Request failed",
      data: null,
      error,
      ...(error?.response?.data ?? {}),
    };
  },
);

export interface ApiError {
  message: string;
  status: number;
}
