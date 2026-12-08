import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import TitleBar from "./components/TitleBar";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <div className="flex h-full flex-col">
      <TitleBar />
      <div className="relative min-h-0 flex-1">
        <App />
      </div>
    </div>
  </React.StrictMode>
);
