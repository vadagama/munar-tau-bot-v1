import { Alert, AlertDescription, Button, LoadingPlaceholder } from "@munar/ui";
import { useMemo } from "react";
import { useLogout } from "@refinedev/core";
import { Link } from "react-router-dom";
import { WorkerApp } from "../../../../prototypes/worker-prototype/worker-app";
import { canSeeTasks, useCabinetIdentity } from "../lib/identity";
import { connectWorker } from "./connection";

export default function WorkerPage() {
  const { identity, roles, isLoading, isError, refreshIdentity } = useCabinetIdentity();
  const { mutate: logout } = useLogout();
  const connection = useMemo(() => identity && connectWorker(identity), [identity]);
  if (isLoading) return <LoadingPlaceholder />;
  if (isError) return <Alert variant="destructive"><AlertDescription>Не удалось загрузить профиль.
    <Button type="button" variant="outline" onClick={() => void refreshIdentity().catch(() => undefined)}>Повторить</Button>
  </AlertDescription></Alert>;
  if (!connection || !canSeeTasks(roles)) return <Alert>
    <AlertDescription>Рабочие задания доступны сотрудникам ОСИ.</AlertDescription>
    <Button asChild variant="outline"><Link to="/">В кабинет</Link></Button>
  </Alert>;
  return <WorkerApp key={identity?.id} connection={connection} onSignOut={() => logout()} />;
}
