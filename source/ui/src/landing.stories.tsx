import type { Meta, StoryObj } from "@storybook/react-vite";
import { TelegramCta } from "../../landing/telegram-cta";

export default {
  id: "landing-telegram",
  title: "Лендинг/Переход в Telegram",
  component: TelegramCta,
  args: { href: "https://t.me/munar_tau_user_bot" },
} satisfies Meta<typeof TelegramCta>;
export const Hero: StoryObj<typeof TelegramCta> = { name: "Основная ссылка", args: { placement: "hero" } };
export const Header: StoryObj<typeof TelegramCta> = { name: "Ссылка в шапке", args: { placement: "header" } };
export const Registration: StoryObj<typeof TelegramCta> = {
  name: "Ссылка в блоке регистрации",
  args: { placement: "registration" },
  decorators: [Story => <div className="bg-primary p-6"><Story /></div>],
};
