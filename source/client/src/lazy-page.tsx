import { lazy, type ComponentType } from "react";
import { Button } from "@munar/ui";

/** После публикации старый адрес модуля может стать недоступен. Обновляем
 * приложение только по выбору пользователя, чтобы не потерять черновик. */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch {
      return { default: function LoadFailure(props: P) {
        const kk = "lang" in props && props.lang === "kk";
        return <div role="alert">
          <p>{kk ? "Бөлім жүктелмеді." : "Не удалось загрузить раздел."}</p>
          <Button onClick={() => window.location.reload()} type="button">
            {kk ? "Бетті жаңарту" : "Обновить страницу"}
          </Button>
        </div>;
      } };
    }
  });
}
