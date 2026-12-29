import { createRoot } from "react-dom/client";
import { App } from "./App";
import "@fontsource-variable/dm-sans";
import "@fontsource/fraunces/400.css";
import "./style.css";

createRoot(document.getElementById("root")!).render(<App />);
