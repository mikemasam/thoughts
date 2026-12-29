import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "../App";
import { detectServerAddress } from "../api/index";
import { SentryReactConfig } from "./instrument";

detectServerAddress().then(() => {});

createRoot(document.getElementById("root")!, SentryReactConfig).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
