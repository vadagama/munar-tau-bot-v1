const product = location.pathname.slice(1);
const names = { resident: "Кабинет жителя", staff: "Кабинет сотрудника" };
const params = new URLSearchParams(location.search);
const code = params.get("code");
history.replaceState(null, "", location.pathname);
if (Object.hasOwn(names, product)) {
  document.querySelector("h1").textContent = names[product];
  const ok = code && /^[A-Za-z0-9_-]{1,256}$/.test(code) && !params.has("error");
  document.querySelector("#message").textContent = ok
    ? "Завершите вход на устройстве, где вы его начали."
    : "Для новой попытки вернитесь в приложение и нажмите «Войти через Telegram».";
  const scheme = "kz.munartau." + product;
  const query = ok ? "code=" + encodeURIComponent(code) : "error=access_denied";
  const link = document.querySelector("a");
  link.href = "intent://auth/callback?" + query + "#Intent;scheme=" + scheme + ";package=" + scheme + ";end";
  link.textContent = product === "resident" ? "Открыть приложение жителя" : "Открыть приложение сотрудника";
  link.hidden = false;
}
