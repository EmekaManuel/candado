import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tokens from "../design/tokens.json" with { type: "json" };

function theme(name: "dark" | "light") {
  const themed = [...tokens.color.tokens, ...tokens.shadow.tokens].map(({ name: key, value }) => `--${key}:${value[name]}`);
  const shared = [...tokens.spacing.tokens, ...tokens.radius.tokens, ...tokens.size.tokens].map(({ name: key, value }) => `--${key}:${value}`);
  return [`color-scheme:${name}`, ...themed, ...shared, `--font-sans:${tokens.type.families.sans}`, `--font-mono:${tokens.type.families.mono}`].join(";");
}

export default defineConfig({
  plugins: [react(), {
    name: "candado-design-tokens",
    transformIndexHtml: () => [{
      tag: "style",
      children: `:root{${theme("dark")}} :root[data-theme="light"]{${theme("light")}}`,
      injectTo: "head-prepend",
    }],
  }],
  server: {
    proxy: { "/api/scan": "http://127.0.0.1:8787" },
  },
});
