import type { StorybookConfig } from "@storybook/react-vite";
import tailwind from "@tailwindcss/vite";

export default {
  framework: "@storybook/react-vite",
  stories: ["../src/**/*.stories.tsx"],
  addons: ["@storybook/addon-a11y", "@storybook/addon-docs"],
  viteFinal(config) {
    config.optimizeDeps ??= {};
    config.optimizeDeps.include = [...(config.optimizeDeps.include ?? []), "react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"];
    config.plugins = [...(config.plugins ?? []), tailwind()];
    return config;
  },
} satisfies StorybookConfig;
