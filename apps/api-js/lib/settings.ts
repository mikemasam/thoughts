const defaultConfig = {
  appname: "Thoughts",
  port: 5656,
  auth: {
    login: true,
    create_account: true,
  },
  pg: {
    query_timeout: 20,
    connection_timeout: 20,
  },
  ai: {
    vercel: {
      api_key: "",
    },
  },
};
export class SettingsManager {
  defaults: any;
  data: any;
  constructor() {
    this.defaults = defaultConfig;
    this.data = {};
  }
}
