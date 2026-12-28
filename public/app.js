const state = {
  events: [], feeds: [], selected: new Set(),
  date: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  view: "month", homeOnly: false
};

const $ = (id) => document.getElementById(id);
const fmtMonth = new Intl.DateTimeFormat("de-DE", { month: "long", year: "numeric" });
const fmtDate = new Intl.DateTimeFormat("de-DE", { weekday: "long", day: "2-digit", month: "long" });
const fmtTime = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function sameDay(a,b){return dateKey(a)===dateKey(b)}
function isHome(event) {
  const text = `${event.title} ${event.location} ${event.description}`.toLowerCase();
  return /heim|surheim|grundschule haslach/.test(text);
}
function visibleEvents() {
  return state.events.filter(e => state.selected.has(e.sourceId) && (!state.homeOnly || isHome(e)))
    .sort((a,b)=>new Date(a.start)-new Date(b.start));
}
function renderFilters() {
  $("team-filters").innerHTML = state.feeds.map(feed => `
    <button class="team-chip ${state.selected.has(feed.id) ? "" : "off"}" data-id="${feed.id}" style="--team:${feed.color}">
      <span class="swatch"></span>${feed.name}
    </button>`).join("");
  $("team-filters").querySelectorAll("button").forEach(button => button.addEventListener("click",()=>{
    const id=button.dataset.id;
    state.selected.has(id)?state.selected.delete(id):state.selected.add(id);
    renderFilters(); render();
  }));
  $("legend").innerHTML = state.feeds.filter(f=>state.selected.has(f.id)).map(f=>
    `<span class="legend-item" style="--team:${f.color}"><i></i>${f.name}</span>`).join("");
}
function renderMonthShortcuts(){
  const months=[];
  for(let offset=-3;offset<=3;offset++){
    const d=new Date(state.date.getFullYear(),state.date.getMonth()+offset,1);
    months.push(`<button data-offset="${offset}" class="${offset===0?"active":""}">${new Intl.DateTimeFormat("de-DE",{month:"short",year:"numeric"}).format(d)}</button>`);
  }
  $("month-shortcuts").innerHTML=months.join("");
  $("month-shortcuts").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{
    state.date=new Date(state.date.getFullYear(),state.date.getMonth()+Number(b.dataset.offset),1);render();
  }));
}
function eventChip(e){
  const time=e.allDay?"":fmtTime.format(new Date(e.start));
  const title=e.title.replace(/</g,"&lt;").replace(/>/g,"&gt;");
  return `<div class="event" title="${title}" style="--event-color:${e.color}">${title} <span class="event-time">${time}</span></div>`;
}
function renderMonth(events){
  const year=state.date.getFullYear(), month=state.date.getMonth();
  const first=new Date(year,month,1), start=new Date(year,month,1-first.getDay()+1);
  // Monday-first calendar
  const mondayOffset=(first.getDay()+6)%7;
  start.setDate(1-mondayOffset);
  const today=new Date();
  const html=["Mo","Di","Mi","Do","Fr","Sa","So"].map(d=>`<div class="weekday">${d}</div>`);
  for(let i=0;i<42;i++){
    const day=new Date(start);day.setDate(start.getDate()+i);
    const dayEvents=events.filter(e=>sameDay(new Date(e.start),day));
    const classes=["day",day.getMonth()!==month?"outside":"",sameDay(day,today)?"today":""].filter(Boolean).join(" ");
    html.push(`<div class="${classes}"><div class="day-number">${day.getDate()}</div>${dayEvents.slice(0,3).map(eventChip).join("")}${dayEvents.length>3?`<div class="more">+ ${dayEvents.length-3} weitere</div>`:""}</div>`);
  }
  $("calendar-grid").innerHTML=html.join("");
  $("calendar-grid").hidden=false;$("event-list").hidden=true;
}
function renderList(events){
  if(!events.length){$("event-list").innerHTML='<div class="empty">Keine Termine in der aktuellen Auswahl.</div>';}
  else {
    let last="";
    $("event-list").innerHTML=events.map(e=>{
      const d=new Date(e.start), key=dateKey(d);
      const heading=key!==last?`<div class="list-day">${fmtDate.format(d)}</div>`:"";
      last=key;
      return `${heading}<div class="list-event" style="--event-color:${e.color}"><div class="details"><strong>${e.title}</strong><small>${e.allDay?"Ganztägig":fmtTime.format(d)} · ${e.source}${e.location?" · "+e.location:""}</small></div></div>`;
    }).join("");
  }
  $("calendar-grid").hidden=true;$("event-list").hidden=false;
}
function render(){
  $("month-label").textContent=fmtMonth.format(state.date);
  renderMonthShortcuts();
  const events=visibleEvents();
  $("event-count").textContent=`${events.length} Begegnungen und Termine`;
  state.view==="month"?renderMonth(events):renderList(events);
  $("month-view").classList.toggle("active",state.view==="month");
  $("list-view").classList.toggle("active",state.view==="list");
  const errors=state.feeds.filter(f=>f.error);
  $("notice").hidden=!errors.length;
  $("notice").textContent=errors.length?`Einige Kalender konnten nicht geladen werden: ${errors.map(f=>f.name+": "+f.error).join(" · ")}`:"";
}
async function load(){
  $("updated").textContent="Kalenderdaten werden geladen …";
  try{
    const response=await fetch("/api/events");
    if(!response.ok)throw new Error(`Serverfehler ${response.status}`);
    const data=await response.json();
    state.events=data.events||[];state.feeds=data.feeds||[];
    if(!state.selected.size)state.feeds.forEach(f=>state.selected.add(f.id));
    renderFilters();render();
    $("updated").textContent=`Zuletzt aktualisiert: ${new Intl.DateTimeFormat("de-DE",{dateStyle:"short",timeStyle:"short"}).format(new Date(data.updatedAt))}`;
  }catch(error){
    $("notice").hidden=false;$("notice").textContent=`Kalender konnten nicht geladen werden: ${error.message}`;
    $("updated").textContent="Verbindung fehlgeschlagen";
  }
}
$("prev").addEventListener("click",()=>{state.date=new Date(state.date.getFullYear(),state.date.getMonth()-1,1);render()});
$("next").addEventListener("click",()=>{state.date=new Date(state.date.getFullYear(),state.date.getMonth()+1,1);render()});
$("today").addEventListener("click",()=>{const d=new Date();state.date=new Date(d.getFullYear(),d.getMonth(),1);render()});
$("month-view").addEventListener("click",()=>{state.view="month";render()});
$("list-view").addEventListener("click",()=>{state.view="list";render()});
$("all-on").addEventListener("click",()=>{state.feeds.forEach(f=>state.selected.add(f.id));renderFilters();render()});
$("all-off").addEventListener("click",()=>{state.selected.clear();renderFilters();render()});
$("home-only").addEventListener("click",()=>{state.homeOnly=!state.homeOnly;$("home-only").classList.toggle("active",state.homeOnly);render()});
$("refresh").addEventListener("click",load);
load();
