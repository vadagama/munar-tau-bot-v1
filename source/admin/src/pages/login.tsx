import { Alert, AlertDescription, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useState } from "react";
import { useLogin } from "@refinedev/core";
import { useNavigate } from "react-router-dom";

import { appEnv } from "@munar/client/env";
import { getSupabase } from "@munar/client/supabase";
import { getAuthCallbackError, hadPkceCodeAtLoad } from "@munar/client/auth-callback";
import { BrandLogo } from "@munar/client/brand-logo";
import loginBg from "@munar/client/login-bg.jpg";



// Страница входа (VS-1, AUTH-01): Telegram OIDC через Supabase Auth (ADR-001).
// Без публичных переменных среды — заглушка VS-0 с пояснением настройки.
export function LoginPage() {
  const { mutate: login, isLoading } = useLogin();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  // Ошибочный возврат от Auth-сервера (см. auth-callback.ts): без уведомления
  // вход выглядит как молчаливый возврат на страницу входа. Текст от сервера
  // (error_description) не показываем — только общее сообщение.
  const [hasCallbackError] = useState(() => getAuthCallbackError() !== null);
  // Возврат из Telegram получен (?code=... в URL при загрузке): пока идёт
  // обмен кода — показываем плейсхолдер, по результату — уводим в
  // кабинет или показываем ошибку обмена.
  const [finishing, setFinishing] = useState(() => appEnv.configured && hadPkceCodeAtLoad());
  // Обмен кода провалился — сеанс не создан (supabase-js глушит ошибку в консоль).
  const [exchangeFailed, setExchangeFailed] = useState(false);

  useEffect(() => {
    const supabase = getSupabase();
    if (supabase === null) {
      setFinishing(false);
      return;
    }
    let cancelled = false;
    // getSession ждёт инициализации клиента вместе с обменом PKCE-кода;
    // таймаут — на случай зависшего сетевого запроса при обмене.
    const timer = setTimeout(() => {
      setFinishing(false);
      setExchangeFailed(true);
    }, 5000);
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      clearTimeout(timer);
      setFinishing(false);
      if (data.session !== null) {
        // Сеанс уже есть (обмен кода прошёл) — не оставляем пользователя
        // на странице входа, уводим в кабинет.
        navigate("/", { replace: true });
      } else if (hadPkceCodeAtLoad()) {
        setExchangeFailed(true);
      }
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [navigate]);

  const handleLogin = () => {
    setError(null);
    login(
      {},
      {
        onError: (loginError) => setError(loginError.message),
      },
    );
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        boxSizing: "border-box",
        padding: 16,
        // Фон — визуализация ЖК (из карточки novostroyki-almaty.kz). Картинка
        // солнечная и используется без затемняющего слоя: белый карточке входа
        // хватает собственной тени для читаемости.
        backgroundImage: `url(${loginBg})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      <Card className="w-full max-w-sm">
        <CardHeader className="justify-items-center text-center">
          <BrandLogo size={32} caption layout="stacked" />
          <CardTitle><h1 className="m-0 mt-3 text-xl">Вход в кабинет ОСИ</h1></CardTitle>
          <CardDescription>Рабочий кабинет сотрудников ОСИ. Для входа используйте Telegram.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {(error || exchangeFailed || hasCallbackError) && <Alert variant="destructive">
            <AlertDescription>{error || "Не удалось завершить вход. Попробуйте войти через Telegram ещё раз."}</AlertDescription>
          </Alert>}
          {finishing && !exchangeFailed ? <LoadingPlaceholder label="Завершаем вход" compact /> :
            <Button disabled={!appEnv.configured || isLoading} aria-busy={isLoading} onClick={handleLogin}>
              Войти через Telegram
            </Button>}
          {!appEnv.configured && <p role="status">Вход в этой среде ещё не настроен.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
