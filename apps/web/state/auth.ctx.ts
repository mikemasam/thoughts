import { create } from "zustand";
import { Util } from "../lib/util";
import { api } from "../api";
import { useNotification } from "../components/notification/notification.ctx";
const defaultConfig = {
  appname: "Thoughts",
  sqlite: false,
  databases: ["postgres", "mysql"],
  auth: {
    login: true,
    first_run: false,
    create_account: false,
    registration_message: "",
  },
};
type AuthState = {
  password: string | null;
  team_id: number | null;
  user: {
    id: number;
    name: string;
    email: string;
    team: any | null;
  } | null;
  status: "unset" | "valid" | "invalid";
  configReady: boolean;
  configFailed: boolean;
  config: typeof defaultConfig;
  load: () => Promise<void>;
  loadConfig: () => Promise<void>;
};
export const useAuthState = create<AuthState>((set, get) => {
  return {
    config: defaultConfig,
    configReady: false,
    configFailed: false,
    status: "unset",
    password: null,
    team_id: null,
    user: null,
    load: async () => {
      const token = Util.getToken();
      if (!token) {
        set({ status: "invalid", user: null });
        return;
      }
      const res = await AuthApi.getAccount();
      if (Util.getToken() !== token) return;
      if (res.success) {
        set({ status: "valid", user: res.data });
      } else {
        set({ status: "invalid", user: null });
      }
    },
    loadConfig: async () => {
      const res = await AuthApi.getConfig();
      if (!res.success) {
        if (!get().configReady) set({ configFailed: true });
        const base_url = api.defaults.baseURL;
        useNotification.getState().error(`Failed to load configurations from ${base_url}`);
        return;
      }
      set((s) => ({
        ...s,
        configReady: true,
        configFailed: false,
        config: {
          ...Util.deepMerge(defaultConfig, res.data),
          databases: res.data.databases ?? defaultConfig.databases,
        },
      }));
    },
  };
});

const LAST_LOGIN_EMAIL_KEY = "thoughts.lastLoginEmail";

export class AuthApi {
  private static saveSession(session: { token: string; user: AuthState["user"] }) {
    Util.setToken(session.token);
    useAuthState.setState({ status: "valid", user: session.user });
  }

  public static getLastLoginEmail(): string {
    try {
      return window.localStorage.getItem(LAST_LOGIN_EMAIL_KEY) ?? "";
    } catch {
      return "";
    }
  }

  public static async login(data: any): Promise<any> {
    const res: any = await api.post("/auth/login", data);
    if (res.success) {
      this.saveSession(res.data);
      if (typeof data.email === "string") {
        try {
          window.localStorage.setItem(LAST_LOGIN_EMAIL_KEY, data.email);
        } catch {
          // Login still succeeds when browser storage is unavailable.
        }
      }
    }
    return res;
  }
  public static async logout() {
    const token = Util.getToken();
    try {
      if (token) await api.post("/auth/logout", {}, { timeout: 5000 });
    } finally {
      // Always sign out locally, including on older servers without logout.
      if (Util.getToken() === token) {
        Util.removeToken();
        useAuthState.setState({ status: "invalid", user: null });
      }
    }
  }
  public static async create_account(data: any): Promise<any> {
    const res: any = await api.post("/auth/signup", data);
    if (res.success) {
      this.saveSession(res.data);
    }
    return res;
  }

  public static async getAccount(): Promise<any> {
    const res: any = await api.get("/auth/account");
    return res;
  }
  public static async getConfig(): Promise<any> {
    const res: any = await api.get("/auth/config");
    return res;
  }
}
