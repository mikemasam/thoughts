import { Util } from "@/lib/util";
import { DateTime } from "luxon";
import { create } from "zustand";
export type NotificationType = {
  _time: number;
  key: string;
  label?: string;
  type: "error" | "success" | "info" | string;
};

type NotificationStore = {
  items: NotificationType[];
  loadingCount: number;
  start_loading: () => void;
  clear_loading: () => void;
  notify: (type: string, label: string) => void;
  success: (label: string) => void;
  error: (label: string) => void;
  info: (label: string) => void;
  clear: (key: string) => void;
};

export const useNotification = create<NotificationStore>((set, get) => {
  return {
    items: [],
    loadingCount: 0,

    start_loading: () => {
      set((state) => {
        const nextCount = state.loadingCount + 1;
        return {
          ...state,
          loadingCount: nextCount,
        };
      });
    },

    clear_loading: () => {
      set((state) => {
        const nextCount = Math.max(0, state.loadingCount - 1);
        return {
          ...state,
          loadingCount: nextCount,
        };
      });
    },

    notify: (type, label) => {
      const key = `${type}_${Util.randomLocalUniqueKey()}`;
      set((state) => ({
        items: [
          { key, label, type, _time: DateTime.now().toMillis() },
          ...state.items,
        ],
      }));
    },
    success: (label) => get().notify("success", label),
    error: (label) => get().notify("error", label),
    info: (label) => get().notify("info", label),
    clear: (key) => {
      set((state) => ({
        items: state.items.filter((item) => item.key !== key),
      }));
    },
  };
});

