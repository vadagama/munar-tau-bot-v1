const byId = id => document.getElementById(id);
const svg = byId('drawing');
const viewport = byId('viewport');
const camera = attachMapCamera(svg);
let zoom = 1, selected = '';
const westFence = 'M1145 1938 1122 1937 1038 1827 933 1600 891 1503 827 1382 728 1195 641 1040 553 888 449 665 319 396 264 281';
const boundary = 'M264 281 L385 236 502 254 621 190 726 451 1364 137 1559 382 1750 390 1890 346 2107 453 2230 602 2540 729 2673 849 2693 1008 2712 1029 2762 1596 2850 1678 2898 1930 2974 2001 2300 1975 1700 1954 1417 1931 ' + westFence.slice(1) + 'Z';
function node(name, attrs, parent = svg) {
  const element = document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,value] of Object.entries(attrs)) element.setAttribute(key,value);
  parent.append(element);
  return element;
}
function resize(){
  camera.setZoom(zoom);
  byId('scale').textContent = Math.round(zoom * 100)+' %';
  byId('minus').disabled = zoom <= 1;
  byId('plus').disabled = zoom >= 3;
}
function draw(){
  svg.replaceChildren();
  const clip=node('clipPath',{id:'inside'},node('defs',{}));
  node('path',{d:boundary},clip);
  node('image',{href:'neighborhood.webp',x:-2354,y:-318,width:7672,height:4288,opacity:.48});
  node('image',{href:'territory.webp',x:115,y:95,width:3000,height:1990,'clip-path':'url(#inside)'});
  node('path',{d:boundary,fill:'none',stroke:'#62676a','stroke-opacity':'.68','stroke-width':4,'stroke-dasharray':'15 9'});
  for(const [code,address,roof] of buildings){
    const link=node('a',{href:'#units/'+code,class:'house'+(selected===code?' active':''),id:'b-'+code,'aria-label':(address || 'Корпус')+' · '+code});
    node('title',{},link).textContent=[address,code].filter(Boolean).join(' · ');
    const shape=node('polygon',{points:roof,class:'footprint'},link);
    const {x,y,width,height}=shape.getBBox();
    const text=node('text',{x:x+width/2,y:y+height/2+(address?-4:10),'font-size':address?28:29},link);
    text.textContent=address || code;
    if(address)node('text',{x:x+width/2,y:y+height/2+29,'font-size':23,style:'font-weight:450'},link).textContent=code;
  }
  resize();
}
function index(){
  const nav=byId('list'), query=byId('search').value.trim().toLowerCase();
  nav.replaceChildren();
  const rows=buildings.filter(([code,address]) => (address+' '+code).toLowerCase().includes(query));
  const groups=new Map();
  for(const [code,address] of rows){
    const group=address ? 'Дом '+address.split(' ')[0] : 'По техническому названию';
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group).push([code,address]);
  }
  for(const [group,members] of [...groups].sort(([a],[b])=>a.localeCompare(b,'ru',{numeric:true}))){
    const heading=document.createElement('h3');heading.textContent=group;nav.append(heading);
    for(const [code,address] of members.sort((a,b)=>(a[1]||a[0]).localeCompare(b[1]||b[0],'ru',{numeric:true}))){
      const a=document.createElement('button');a.type='button';a.textContent=address || code;
      a.setAttribute('aria-pressed',String(code===selected));
      a.onclick=()=>{
        selected=code;
        history.replaceState(null,'','#map/'+code);
        for(const row of nav.querySelectorAll('button')){
          row.classList.toggle('active',row===a);
          row.setAttribute('aria-pressed',String(row===a));
        }
        const target=byId('b-'+code);
        for(const house of svg.querySelectorAll('.house'))house.classList.toggle('active',house===target);
        const box=target.querySelector('polygon').getBBox();
        camera.reveal({x:box.x+box.width/2,y:box.y+box.height/2});
      };
      if(code===selected)a.className='active';
      if(address){const small=document.createElement('small');small.textContent=code;a.append(small)}
      nav.append(a);
    }
  }
  if(!rows.length){const p=document.createElement('p');p.textContent='Корпус не найден';nav.append(p)}
}
function route(){
  const [page,id]=location.hash.slice(1).split('/');
  const building=buildings.find(row=>row[0]===id);
  if(building)selected=id;
  const units=page==='units' && !!building;
  byId('workspace').hidden=units;byId('units').hidden=!units;byId('back').hidden=!units;
  byId('title').textContent=byId('crumb').textContent=units?'Помещения':'Карта';
  if(units){
    const [code,address]=building;
    byId('filter').textContent=[address,code].filter(Boolean).join(' · ');
    byId('unitNote').textContent=address?'Пример списка квартир выбранного корпуса.':'В исходном реестре квартиры для этого корпуса не сопоставлены.';
    byId('unitTable').hidden=!address;
    document.querySelectorAll('.buildingName').forEach(td=>td.textContent=address);
    byId('title').focus();
  }else{
    draw();index();
    if(selected)byId('b-'+selected).focus({preventScroll:true});
  }
}
byId('back').onclick=()=>location.hash='map/'+selected;
for(const [id,step] of [['minus',-.5],['plus',.5],['fit',0]])byId(id).onclick=()=>{
  zoom=step ? Math.min(3,Math.max(1,zoom+step)) : 1;resize();
  if(!step)camera.setZoom(zoom,true);
};
byId('search').oninput=index;

addEventListener('hashchange',route);
route();
