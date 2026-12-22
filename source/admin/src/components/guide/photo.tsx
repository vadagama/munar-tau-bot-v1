import { ZoomIn, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { apiFetch } from "@munar/client/api";

export type Marker = [label: string, left: number, top: number, width: number, height: number];
export type MarkerMap = Record<string, Marker[]>;

function Highlight({ marker, number }: { marker: Marker; number: number }) {
  const [, x, y, w, h] = marker;
  const tipX = x + w / 2;
  const direction = y > 85 ? -1 : 1;
  const side = tipX > 1350 ? -1 : 1;
  const tipY = direction < 0 ? y - 6 : y + h + 6;
  const cx = tipX + 54 * side;
  const cy = tipY + 44 * direction;
  const arrow = `M${cx} ${cy} L${tipX} ${tipY} l${5 * side} ${17 * direction} M${tipX} ${tipY} l${18 * side} ${2 * direction}`;
  return <svg viewBox="0 0 1440 900" aria-hidden="true">
    {["white", "#a53b12"].map((stroke, i) => <g key={stroke} stroke={stroke} fill="none">
      <rect x={x-3} y={y-3} width={w+6} height={h+6} rx="6" strokeWidth={i ? 4 : 8} />
      <path d={arrow} strokeWidth={i ? 5 : 10} strokeLinecap="round" strokeLinejoin="round" />
    </g>)}
    <circle cx={cx} cy={cy} r="19" fill="#a53b12" stroke="white" strokeWidth="3" />
    <text x={cx} y={cy+1} fill="white" textAnchor="middle" dominantBaseline="central" fontSize="22" fontWeight="700">{number}</text>
  </svg>;
}

export function GuidePhoto({ shot, caption, markers, onError }: {
  shot: string; caption: string; markers: Marker[]; onError: (reason: unknown) => void;
}) {
  const figure = useRef<HTMLElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const captionId = useId();
  const [image, setImage] = useState("");
  const [index, setIndex] = useState(0);
  const [fullSize, setFullSize] = useState(false);
  const marker = markers[index];
  useEffect(() => {
    const controller = new AbortController();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void apiFetch<{ image: string }>("/v1/staff-guide", { query: { photo: shot }, signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) setImage(data.image); })
        .catch(reason => { if (!controller.signal.aborted) onError(reason); });
    }, { rootMargin: "200px" });
    if (figure.current) observer.observe(figure.current);
    return () => { observer.disconnect(); controller.abort(); };
  }, [shot, onError]);
  useEffect(() => {
    const viewport = view.current;
    if (!fullSize || !marker || !viewport) return;
    const [, x, y, w, h] = marker;
    const scale = viewport.scrollWidth / 1440;
    viewport.scrollTo((x + w / 2) * scale - viewport.clientWidth / 2, (y + h / 2) * scale - viewport.clientHeight / 2);
  }, [marker, fullSize]);

  const picture = <span className="shot-frame">
    {image && <img src={image} width="1440" height="900" alt={caption} />}
    {image && marker && <Highlight marker={marker} number={index + 1} />}
  </span>;
  const controls = <div className="shot-steps" role="group" aria-label="Подсказки на снимке">
    {markers.map(([label], i) => <button key={i} type="button" onClick={() => setIndex(i)} aria-pressed={index === i}>
      <span>{i + 1}</span>{label}
    </button>)}
  </div>;
  return <figure ref={figure} data-shot={shot}>
    <button type="button" className="shot-zoom" disabled={!image} aria-label={"Увеличить снимок. " + caption}
      onClick={() => dialog.current?.showModal()}>{picture}<ZoomIn className="zoom" size={24} /></button>
    <figcaption>{caption}</figcaption>{controls}
    <dialog ref={dialog} aria-labelledby={captionId} className={fullSize ? "full-size" : ""} onClose={() => setFullSize(false)}
      onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="photo-tools">
        <button type="button" aria-pressed={fullSize} onClick={() => setFullSize(!fullSize)}>{fullSize ? "Вписать в экран" : "Исходный размер"}</button>
        <button type="button" aria-label="Закрыть изображение" onClick={() => dialog.current?.close()}><X size={20}/></button>
      </div>
      <div className="photo-scroll" ref={view}>{picture}</div><p id={captionId}>{caption}</p>{controls}
    </dialog>
  </figure>;
}
