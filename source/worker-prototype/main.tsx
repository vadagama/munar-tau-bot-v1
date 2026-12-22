import { Button } from "@munar/ui";
import "./demo.css";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrandLogo } from "../admin/src/components/brand-logo";
import { taskRequests } from "./demo-requests";
import { WorkerApp } from "./worker-app";

const signOutKey = "munar-worker-demo-signed-out";

function DemoSignIn({ onSignIn }: { onSignIn: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, []);

  return <main className="demo-entry">
    <BrandLogo size={32} caption="Кабинет исполнителя" />
    <h1 ref={heading} tabIndex={-1}>Вы вышли из приложения</h1>
    <Button onClick={onSignIn}>Войти в демо-режим</Button>
  </main>;
}

function DemoSession() {
  const [signedOut, setSignedOut] = useState(() => {
    try {
      return localStorage.getItem(signOutKey) === "1";
    } catch {
      return false;
    }
  });

  function changeSession(nextSignedOut: boolean) {
    try {
      if (nextSignedOut) localStorage.setItem(signOutKey, "1");
      else localStorage.removeItem(signOutKey);
    } catch {
      // The current page still supports a session when browser storage is blocked.
    }
    history.replaceState(history.state, "", "#/");
    setSignedOut(nextSignedOut);
  }

  return signedOut
    ? <div className="worker-surface"><DemoSignIn onSignIn={() => changeSession(false)} /></div>
    : <WorkerApp demoRequests={taskRequests} onSignOut={() => changeSession(true)} />;
}

createRoot(document.getElementById("root")!).render(<DemoSession />);
