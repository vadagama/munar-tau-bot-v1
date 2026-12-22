import { useContext, useState } from "react";
import { toast } from "sonner";
import type { CabinetAppearance, CabinetAppearanceSettings } from "../../../core/src/domains/cabinet/appearance";
import { AppearanceFields } from "../components/cabinet-appearance/appearance-fields";
import { Button } from "../components/cabinet-button";
import { PageLayout } from "../components/page-layout";
import { Alert, LoadingPlaceholder } from "../display-ui";
import { ApiClientError, apiFetch } from "@munar/client/api";
import { CABINET_APPEARANCE_PATH, CabinetAppearanceContext } from "../lib/cabinet-appearance";

export function AppearanceSettingsPage() {
  const context = useContext(CabinetAppearanceContext);
  const [draft, setDraft] = useState<{ value: CabinetAppearance; version: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const settings = context?.settings;
  const changedElsewhere = !!draft && !!settings && draft.version !== settings.version;
  const dirty = !!draft && !!settings &&
    (draft.value.theme !== settings.theme || draft.value.artwork !== settings.artwork);

  async function save() {
    if (!context || !draft || saving || changedElsewhere) return;
    setSaving(true);
    setError("");
    try {
      const result = await apiFetch<CabinetAppearanceSettings>(CABINET_APPEARANCE_PATH, {
        method: "PUT",
        body: { ...draft.value, expected_version: draft.version },
      });
      context.accept(result);
      setDraft(null);
      toast.success("Оформление кабинета сохранено");
    } catch (cause) {
      if (cause instanceof ApiClientError && cause.code === "CONCURRENT_MODIFICATION") await context.reload();
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить оформление кабинета");
    } finally {
      setSaving(false);
    }
  }

  if (!context?.canEdit) return <PageLayout title="Внешний вид">
    <Alert type="warning" message="Изменение оформления доступно председателю и администратору вне эмуляции." />
  </PageLayout>;

  return <PageLayout title="Внешний вид">
    <p className="text-muted-foreground mb-4">Тема и иллюстрация применяются в кабинете всех сотрудников ОСИ.</p>
    {!settings && (context?.loadFailed
      ? <Alert type="error" message="Не удалось загрузить оформление кабинета"
        action={<Button onClick={() => void context.reload()}>Повторить</Button>} />
      : <LoadingPlaceholder label="Загрузка оформления кабинета" />)}
    {settings && <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <AppearanceFields value={draft?.value ?? settings} onChange={value => {
        setDraft({ value, version: draft?.version ?? settings.version });
        setError("");
      }} disabled={saving || changedElsewhere} />
      {changedElsewhere
        ? <Alert type="warning" message="Другой сотрудник изменил оформление. Загрузите текущие настройки." />
        : error && <Alert type="error" message={error} />}
      <div className="cabinet-appearance-actions">
        <Button type="primary" htmlType="submit" loading={saving} disabled={!dirty || changedElsewhere}>Сохранить для всех</Button>
        {draft && <Button disabled={saving} onClick={() => { setDraft(null); setError(""); }}>
          {changedElsewhere ? "Загрузить текущие настройки" : "Отменить изменения"}
        </Button>}
      </div>
    </form>}
  </PageLayout>;
}
