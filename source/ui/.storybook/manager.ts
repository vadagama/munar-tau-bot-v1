import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";
addons.setConfig({
  theme: create({ base: "light", brandTitle: "Мунар Тау · UI", colorPrimary: "#244c43", colorSecondary: "#244c43",
    appBg: "#f6f7f8", appContentBg: "#ffffff", appBorderColor: "#d9dce0", textColor: "#24292f", appBorderRadius: 8 }),
});
