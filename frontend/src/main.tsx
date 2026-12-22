import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./app";
import "./style.css";

createRoot(document.getElementById("root")!).render(
  <TooltipProvider delayDuration={350}>
    <App />
    <Toaster position="top-center" richColors />
  </TooltipProvider>,
);
