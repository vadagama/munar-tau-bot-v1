// Генерация автономного HTML штатными компонентами кабинета.
import React from "../../source/node_modules/react";
import {renderToStaticMarkup} from "../../source/node_modules/react-dom/server";
import {Map, Plus, Minus, Maximize, ArrowLeft, Search, ChevronRight, Building2} from "../../source/node_modules/lucide-react";
import {BrandLogo} from "../../source/admin/src/components/brand-logo";
import {Button} from "../../source/ui/src/components/ui/button";
import {Input} from "../../source/ui/src/components/ui/input";
import {Badge} from "../../source/ui/src/components/ui/badge";
import {Table,TableHeader,TableBody,TableRow,TableHead,TableCell} from "../../source/ui/src/components/ui/table";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {createRequire} from "node:module";
const {compile}=createRequire(resolve("source/package.json"))("@tailwindcss/node");
async function build(){
const page=renderToStaticMarkup(<>
<header><BrandLogo size={28} caption="Кабинет ОСИ"/><div className="crumb">Объекты эксплуатации <ChevronRight size={14}/><strong id="crumb">Карта</strong></div></header>
<main><div className="heading"><h1 id="title" tabIndex={-1}>Карта</h1><Button id="back" variant="outline" hidden><ArrowLeft/>На карту</Button></div>
<div className="workspace" id="workspace"><aside><div className="index-head"><Building2 size={17}/><h2>Корпуса</h2><Badge variant="secondary">36</Badge></div>
<label className="search"><Search size={16}/><Input id="search" type="search" placeholder="Адрес или тех. название" aria-label="Найти корпус"/></label><nav aria-label="Список корпусов" id="list"/></aside>
<section className="viewer" aria-label="План территории"><div className="tools"><span className="layer-title"><Map size={16}/>Территория</span><div className="zoom"><Button size="icon-sm" variant="outline" id="minus" aria-label="Уменьшить"><Minus/></Button><Button size="icon-sm" variant="outline" id="plus" aria-label="Увеличить"><Plus/></Button><Button size="icon-sm" variant="outline" id="fit" aria-label="Показать весь ЖК"><Maximize/></Button></div></div>
<div id="viewport"><svg id="drawing" role="group" aria-label="Интерактивные контуры корпусов"/></div>
<footer><span id="sourceNote">Граница ЖК является ориентировочной</span><span id="scale"/></footer></section></div>
<section id="units" hidden><h2 id="filter"/><p id="unitNote"/><Table id="unitTable"><TableHeader><TableRow>{['Здание','Тип','Номер','Состояние'].map(t=><TableHead key={t}>{t}</TableHead>)}</TableRow></TableHeader><TableBody>{['1','2'].map((n,i)=><TableRow key={n}><TableCell className="buildingName"/><TableCell>Квартира</TableCell><TableCell>{n}</TableCell><TableCell><Badge variant={i?'warning-light':'success-light'}>{i?'На уточнении':'Действует'}</Badge></TableCell></TableRow>)}</TableBody></Table></section>
</main></>);
const base=resolve('source/ui/src');
const compiler=await compile(readFileSync(base+'/theme.css','utf8'),{base,onDependency(){}});
const candidates=Array.from(page.matchAll(/class="([^"]+)"/g)).flatMap(m=>m[1].split(' '));
writeFileSync('prototypes/estate-map/index.html','<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Карта · Мунар Тау</title><style>'+compiler.build(candidates)+'</style><link rel="stylesheet" href="map.css"><body>'+page+'<script src="buildings.js"></script><script src="map-camera.js"></script><script src="map.js"></script></body></html>');
}
build().catch(error=>{console.error(error);process.exitCode=1});
