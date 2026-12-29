let LOCAL_UNIQUE_KEY_COUNTER = 1;
export class Util {
  public static ectx() {
    const ectx = (window as any).ectx;
    return ectx;
  }
  public static setToken(token: string) {
    localStorage.setItem("token", token);
  }
  public static removeToken() {
    localStorage.removeItem("token");
  }
  public static getToken() {
    return localStorage.getItem("token");
  }

  static deepMerge<T extends Record<string, any>>(
    target: T,
    source: Partial<T>,
  ): T {
    const result = structuredClone(target);

    for (const key of Object.keys(source) as (keyof T)[]) {
      const sourceValue = source[key];
      const targetValue = result[key];

      result[key] =
        sourceValue !== null &&
        targetValue !== null &&
        typeof sourceValue === "object" &&
        typeof targetValue === "object" &&
        !Array.isArray(sourceValue) &&
        !Array.isArray(targetValue)
          ? Util.deepMerge(targetValue, sourceValue as any)
          : (structuredClone(sourceValue) as T[keyof T]);
    }

    return result;
  }

  static randomLocalUniqueKey() {
    const rand = () => Math.random().toString(36).slice(2);
    return `${Date.now()}${(LOCAL_UNIQUE_KEY_COUNTER++).toString(36)}${rand()}${rand()}`.toUpperCase();
  }
}
