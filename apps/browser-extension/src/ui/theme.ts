import "../../../tauri-gui/src/ui/theme/palette-light.generated.css";
import "../../../tauri-gui/src/ui/theme/palette-dark.generated.css";
import "./ui.css";

// The Mokun palette is scoped by `data-theme`; follow the browser's color scheme.
const query = window.matchMedia("(prefers-color-scheme: dark)");
const apply = () => {
  document.documentElement.dataset.theme = query.matches ? "dark" : "light";
};
apply();
query.addEventListener("change", apply);
