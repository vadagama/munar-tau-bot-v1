import { Alert, AlertDescription, Button, Card, CardContent, LoadingPlaceholder } from "@munar/ui";
import { useEffect, useState } from "react";
import { apiFetch } from "./api";

export function ResidentProfile({ lang }: { lang: "ru" | "kk" }) {
  const kk = lang === "kk";
  const [name, setName] = useState<string | null>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void apiFetch<{ person: { full_name: string } }>("/v1/meta/me").then(({ person }) => {
      if (current) setName(person.full_name);
    }).catch(() => {
      if (current) setName(null);
    });
    return () => { current = false; };
  }, [attempt]);

  return <main>
    <h1>Профиль</h1>
    {name === undefined && <LoadingPlaceholder label={kk ? "Профиль жүктелуде" : "Загрузка профиля"} />}
    {name === null && <Alert variant="destructive"><AlertDescription>
      {kk ? "Профильді жүктеу мүмкін болмады" : "Не удалось загрузить профиль"}
      <Button variant="outline" onClick={() => {
        setName(undefined);
        setAttempt(value => value + 1);
      }}>{kk ? "Қайталау" : "Повторить"}</Button>
    </AlertDescription></Alert>}
    {typeof name === "string" && <Card><CardContent>
      <dl>
        <dt>{kk ? "Аты-жөні" : "ФИО"}</dt>
        <dd className="m-0 break-words">{name}</dd>
      </dl>
    </CardContent></Card>}
  </main>;
}
