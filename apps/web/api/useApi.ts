import { useCallback, useEffect, useRef, useState } from "react";
import { type AxiosRequestConfig } from "axios";
import { api } from "../api";

type UseApiOptions<T> = AxiosRequestConfig & {
  auto?: boolean;
  pageSize?: number;
  initialParams?: object;
  appendPages?: boolean;
  defaultData?: T[];

  getItems?: (res: any) => T[];
  getTotalPages?: (res: any) => number;
};

type State<T> = {
  data: T[];
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  params: any;
};

export function useApi<T = any>(url: string, opts: UseApiOptions<T> = {}) {
  const {
    auto = true,
    pageSize = 15,
    initialParams,
    appendPages = false,
    defaultData = [],
    getItems,
    getTotalPages,
  } = opts;

  const [state, setState] = useState<State<T>>({
    data: defaultData,
    loading: auto,
    error: null,
    hasMore: false,
    params: {},
  });
  const requestId = useRef(0);
  const loader = useRef<(params?: object, refresh?: boolean) => Promise<T[]>>(
    async () => [],
  );
  const retryRequest = useRef<() => Promise<T[]>>(async () => []);
  loader.current = async (params?: object, refresh = false) => {
    retryRequest.current = () => loader.current(params, refresh);
    const id = ++requestId.current;
    setState((s) => ({
      ...s,
      loading: true,
      error: null,
    }));

    if (params === undefined) params = state.params;
    try {
      const loadPage = async (page?: number) => {
        const res = await api.get<unknown, {
          success?: boolean;
          message?: string;
          data?: any;
        }>(url, {
          params: {
            ...params,
            ...(page == null ? {} : { page }),
            per_page: pageSize,
          },
        });
        if (res.success === false) throw new Error(res.message || "Could not load results.");
        return {
          items: (getItems ? getItems(res.data) : res.data?.data ?? []) as T[],
          page: res.data?.page ?? 1,
        };
      };
      const pages = refresh && appendPages
        ? await Promise.all(Array.from({ length: state.params.page || 1 }, (_, index) => loadPage(index + 1)))
        : [await loadPage()];
      if (id !== requestId.current) return [];
      const lastPage = pages[pages.length - 1];
      const items = pages.flatMap((entry) => entry.items);
      const page = lastPage.page;

      setState((s) => ({
        ...s,
        data: !refresh && appendPages && page > 1 ? [...s.data, ...items] : items,
        hasMore: lastPage.items.length >= pageSize,
        params: { ...params, page },
        loading: false,
      }));

      return items;
    } catch (err) {
      if (id !== requestId.current) return [];
      setState((s) => ({
        ...s,
        loading: false,
        error: err instanceof Error ? err.message : "Could not load results.",
      }));

      return [];
    }
  };

  const refresh = () => {
    if (state.loading) return;
    return loader.current(initialParams ?? state.params, true);
  };

  const nextPage = useCallback(() => {
    return loader.current({ ...state.params, page: state.params.page + 1 });
  }, [state.params]);

  const prevPage = useCallback(() => {
    return loader.current({ ...state.params, page: state.params.page - 1 });
  }, [state.params]);

  const reset = useCallback(() => {
    requestId.current++;
    setState({
      data: [],
      loading: false,
      error: null,
      hasMore: false,
      params: {},
    });
  }, []);

  useEffect(() => {
    if (auto) {
      loader.current(initialParams ?? { page: 0 });
    }
    return () => { requestId.current++; };
  }, [auto, initialParams, url]);

  const slowRef = useRef<any>(null);
  const slow = (_params: any) => {
    clearTimeout(slowRef.current);
    slowRef.current = setTimeout(() => {
      loader.current({
        page: 0,
        ..._params,
      });
    }, 1000 * 1);
  };

  return {
    ...state,
    load: loader.current,
    slow,
    refresh,
    retry: () => retryRequest.current(),
    nextPage,
    prevPage,
    reset,
  };
}
