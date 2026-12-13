import { useEffect, useId, useRef, useState } from "react";
import { Button } from "./button";

export function CameraDialog({ kk, onPick, onClose }: {
  kk: boolean;
  onPick: (file: File) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<"opening" | "ready" | "saving" | "unavailable" | "failed">("opening");

  useEffect(() => {
    const modal = dialog.current!;
    const preview = video.current!;
    let active = true;
    let stream: MediaStream | undefined;
    modal.showModal();

    async function openCamera() {
      try {
        const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } });
        if (!active || !modal.open) {
          camera.getTracks().forEach(track => track.stop());
          return;
        }
        stream = camera;
        preview.srcObject = stream;
        await preview.play();
        if (active && modal.open) setStatus("ready");
      } catch {
        stream?.getTracks().forEach(track => track.stop());
        if (active && modal.open) setStatus("unavailable");
      }
    }

    void openCamera();
    return () => {
      active = false;
      stream?.getTracks().forEach(track => track.stop());
      preview.srcObject = null;
    };
  }, []);

  function takePhoto() {
    const preview = video.current;
    if (!preview?.videoWidth || !preview.videoHeight) return;
    const canvas = document.createElement("canvas");
    canvas.width = preview.videoWidth;
    canvas.height = preview.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setStatus("failed");
      return;
    }
    context.drawImage(preview, 0, 0);
    setStatus("saving");
    canvas.toBlob(blob => {
      if (!dialog.current?.open) return;
      if (!blob) {
        setStatus("failed");
        return;
      }
      dialog.current.close();
      onPick(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
    }, "image/jpeg", 0.9);
  }

  return <dialog ref={dialog} className="media-file-preview" aria-labelledby={titleId} onClose={onClose}>
    <div className="media-file-preview-header"><h2 id={titleId}>Камера</h2></div>
    <video ref={video} autoPlay muted playsInline hidden={status === "unavailable"} />
    {status === "opening" && <p role="status">{kk ? "Камера ашылуда…" : "Открываем камеру…"}</p>}
    {status === "unavailable" && <p role="alert">{kk
      ? "Камера қолжетімсіз. Telegram қолданбасына камераны пайдалануға рұқсат беріңіз немесе галереядан фото таңдаңыз."
      : "Камера недоступна. Разрешите Telegram доступ к камере или выберите фото из галереи."}</p>}
    {status === "failed" && <p role="alert">{kk ? "Фото сақталмады." : "Не удалось сохранить снимок."}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={status !== "ready" && status !== "failed"} onClick={takePhoto}>
        {kk ? "Фото түсіру" : "Снять фото"}
      </Button>
      <Button type="button" variant="outline" autoFocus onClick={() => dialog.current?.close()}>
        {kk ? "Бас тарту" : "Отмена"}
      </Button>
    </div>
  </dialog>;
}
