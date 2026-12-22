import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Archive, Building2, CircleParking, Construction, Map as MapIcon, Maximize, Minus, Plus, Store } from "lucide-react";
import { Badge, Button, Input } from "@munar/ui";
import { PageLayout } from "../../components/page-layout";
import { useCabinetIdentity } from "../../lib/identity";
import { mapBuildings, type MapBuilding } from "./buildings";
import { Switch } from "../../forms-ui";
import { apiFetch } from "@munar/client/api";
import { labelPosition, registryMarkers, type Layer, type Barrier, type Premise } from "./object-layers";
import neighborhood from "./neighborhood.webp";
import { attachMapCamera } from "./map-camera";
import territory from "./territory.webp";
import "./estate-map.css";

const estateBoundary = "M264 281 L385 236 502 254 621 190 726 451 1364 137 1559 382 1750 390 1890 346 2107 453 2230 602 2540 729 2673 849 2693 1008 2712 1029 2762 1596 2850 1678 2898 1930 2974 2001 2300 1975 1700 1954 1417 1931 1145 1938 1122 1937 1038 1827 933 1600 891 1503 827 1382 728 1195 641 1040 553 888 449 665 319 396 264 281Z";

const objectKinds = [
  { key: "buildings", label: "Здания", icon: Building2 },
  { key: "barriers", label: "Шлагбаумы", icon: Construction },
  { key: "parking", label: "Подземные парковки", icon: CircleParking },
  { key: "storage", label: "Кладовки", icon: Archive },
  { key: "commercial", label: "Коммерческие помещения", icon: Store },
] as const;

const sorted = [...mapBuildings].sort((a, b) =>
  Number(Boolean(b.address)) - Number(Boolean(a.address)) ||
  (a.address || a.code).localeCompare(b.address || b.code, "ru", { numeric: true }));

const connectionsUrl = (code: string) => "/registry/connections?corpus=" + encodeURIComponent(code);

export function EstateMapPage() {
  const { roles, isLoading, identity } = useCabinetIdentity();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [zoom, setZoom] = useState(1);
  const selected = params.get("corpus");
  const drawing = useRef<SVGSVGElement>(null);
  const camera = useRef<ReturnType<typeof attachMapCamera> | null>(null);
  const visible = roles.some(role => ["chairman", "administrator", "deputy"].includes(role));
  const [layers, setLayers] = useState<Record<Layer, boolean>>({
    buildings: true, barriers: true, parking: true, storage: true, commercial: true,
  });
  const [registry, setRegistry] = useState<ReturnType<typeof registryMarkers>>();
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    setRegistry(undefined);
    setErrors([]);
    if (!visible) return;
    void Promise.allSettled([
      apiFetch<{ items: Record<string, unknown>[] }>("/v1/registry/buildings"),
      apiFetch<{ items: Premise[] }>("/v1/registry/premises"),
      apiFetch<{ barriers: Barrier[] }>("/v1/access-applications/barriers"),
    ]).then(([buildings, premises, barriers]) => {
      if (!active) return;
      setRegistry(registryMarkers(buildings.status === "fulfilled" ? buildings.value.items : [],
        premises.status === "fulfilled" ? premises.value.items : [],
        barriers.status === "fulfilled" ? barriers.value.barriers ?? [] : []));
      const failures = [];
      if (buildings.status === "rejected") failures.push("здания");
      if (premises.status === "rejected") failures.push("помещения");
      if (barriers.status === "rejected") failures.push("ограждения");
      setErrors(failures);
    });
    return () => { active = false; };
  }, [visible, identity?.me.person.id, identity?.me.emulation?.session_id]);
  const visibleMarkers = registry?.markers.filter(marker => layers[marker.layer]) ?? [];
  const unplacedCount = objectKinds.reduce((count, { key }) =>
    key !== "buildings" && layers[key] ? count + (registry?.unplaced[key] ?? 0) : count, 0);
  useEffect(() => {
    if (!drawing.current) return;
    camera.current = attachMapCamera(drawing.current);
    return () => { camera.current?.dispose(); camera.current = null; };
  }, [visible]);
  function changeZoom(value: number, reset = false) {
    setZoom(value);
    camera.current?.setZoom(value, reset);
  }
  useEffect(() => { if (!document.activeElement?.closest(".estate-map nav")) drawing.current?.querySelector<SVGAElement>('a[aria-current="true"]')?.focus({ preventScroll: true }); }, [selected, isLoading]);
  const query = search.trim().toLowerCase();
  const groups = new Map<string, MapBuilding[]>();
  for (const building of sorted) {
    if (query && !(building.address + " " + building.code).toLowerCase().includes(query)) continue;
    const house = building.address.split(" ")[0] ?? "";
    const group = groups.get(house) ?? [];
    group.push(building);
    groups.set(house, group);
  }
  function openConnections(event: MouseEvent, code: string) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    // Сохраняем выбор в текущей записи истории для штатной кнопки «Назад».
    navigate("/registry/map?corpus=" + code, { replace: true });
    navigate(connectionsUrl(code));
  }
  if (!visible) {
    return <PageLayout title="Карта">{isLoading ? "Загрузка…" : "Нет доступа к реестру объектов эксплуатации."}</PageLayout>;
  }
  return <PageLayout title="Карта">
    <ul className="estate-map__kinds" aria-label="Виды объектов эксплуатации">
      {objectKinds.map(({ key, label, icon: Icon }) => <li key={key}><label>
        <Switch checked={layers[key]} onChange={checked => setLayers(previous => ({ ...previous, [key]: checked }))} />
        <Icon size={16} aria-hidden />{label}
      </label></li>)}
    </ul>
    {errors.length > 0 && <p role="alert">Не удалось загрузить: {errors.join(", ")}.</p>}
    {unplacedCount > 0 && <p role="status">Объектов без привязки к схеме: {unplacedCount}</p>}
    <div className="estate-map">
    <aside aria-label="Корпуса"><div className="estate-map__heading"><strong>Корпуса</strong><Badge variant="secondary">{mapBuildings.length}</Badge></div>
      <Input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="Найти корпус" placeholder="Адрес или тех. название"/>
      <nav aria-label="Список корпусов">{[...groups].map(([house, buildings]) => <div key={house}>
        <h3>{house ? `Дом ${house}` : "По техническому названию"}</h3>{buildings.map(({ code, address, points }) => <button key={code} type="button"
          aria-pressed={selected === code} onClick={() => {
            setLayers(previous => ({ ...previous, buildings: true }));
            camera.current?.reveal(labelPosition(points));
            setParams({ corpus: code }, { replace: true });
          }}>
          {address || code}{address && <small>{code}</small>}</button>)}</div>)}
        {!groups.size && <p>Корпус не найден</p>}</nav></aside>
    <div className="estate-map__viewer"><div className="estate-map__tools"><span><MapIcon size={16}/>Территория</span>
      <div><Button variant="outline" size="icon-sm" aria-label="Уменьшить" disabled={zoom === 1} onClick={() => changeZoom(zoom - .5)}><Minus/></Button>
      <Button variant="outline" size="icon-sm" aria-label="Увеличить" disabled={zoom === 3} onClick={() => changeZoom(zoom + .5)}><Plus/></Button>
      <Button variant="outline" size="icon-sm" aria-label="Показать весь ЖК" onClick={() => changeZoom(1, true)}><Maximize/></Button></div></div>
      <div className="estate-map__viewport"><svg ref={drawing} viewBox="115 95 3000 1990" width="100%" height="100%" role="group" aria-label="Интерактивные контуры корпусов">
        <image href={neighborhood} x="-2354" y="-318" width="7672" height="4288" opacity=".48"/>
        <defs><clipPath id="estate-boundary"><path d={estateBoundary}/></clipPath></defs>
        <image clipPath="url(#estate-boundary)" href={territory} x="115" y="95" width="3000" height="1990"/>
        <path d={estateBoundary} fill="none" stroke="#62676a" strokeOpacity=".68" strokeWidth="4" strokeDasharray="15 9"/>
        {layers.buildings && mapBuildings.map(({ code, address, points }) => {
          const label = [address, code].filter(Boolean).join(" · ");
          const { x, y } = labelPosition(points);
          return <a key={code} href={connectionsUrl(code)} aria-label={label}
            aria-current={selected === code || undefined} onClick={event => openConnections(event, code)}><title>{label}</title><polygon points={points}/>
            <text x={x} y={y + (address ? -4 : 10)} fontSize={address ? 28 : 29}>{address || code}</text>
            {address && <text x={x} y={y + 29} fontSize={23}>{code}</text>}</a>;
        })}
        {visibleMarkers.map(marker => {
          const kind = objectKinds.find(kind => kind.key === marker.layer)!;
          const label = kind.label + ": " + marker.names.join(", ");
          const offset = { barriers: -30, parking: -30, storage: 0, commercial: 30 }[marker.layer];
          const isBarrier = marker.layer === "barriers";
          return <g key={marker.layer + ":" + marker.x + ":" + marker.y} role="img" aria-label={label}
            transform={`translate(${marker.x + (isBarrier ? 0 : offset)},${marker.y + (isBarrier ? 0 : 36)}) scale(${isBarrier ? 2 : 1})`}>
            <title>{label}</title>
            <circle r="15" fill="var(--card)" stroke="var(--primary)" strokeWidth="2" />
            <kind.icon x="-10" y="-10" width="20" height="20" color="var(--primary)" aria-hidden />
          </g>;
        })}
      </svg></div><footer><span>Граница ЖК ориентировочная · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a></span><span>{zoom * 100} %</span></footer>
    </div></div></PageLayout>;
}
