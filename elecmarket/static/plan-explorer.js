"use strict";
(() => {
  const canvas = $("schedule-chart");
  const layout = document.querySelector(".layout");
  const edit = document.createElement("button"); edit.type = "button"; edit.className = "text-button"; edit.textContent = "Edit home setup ↗";
  $("plan-results").querySelector(".result-title").append(edit);
  edit.addEventListener("click", () => {
    layout.classList.add("editing");
    $("home-settings").scrollIntoView({behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  });
  const originalRender = render;
  render = function (plan) {
    layout.classList.add("has-plan"); layout.classList.remove("editing");
    originalRender(plan);
  };
  const tools = document.createElement("div"); tools.className = "chart-tools";
  const mode = document.createElement("select"); mode.setAttribute("aria-label", "Chart view");
  for (const [value,label] of [["power","Energy flows · kW"],["battery","Battery charge · kWh"],["price","Buying & export prices · EUR/kWh"]]) mode.add(new Option(label,value));
  const slider = document.createElement("input"); Object.assign(slider,{type:"range",min:0,max:95,value:0}); slider.setAttribute("aria-label","Inspect quarter-hour interval");
  const detail = document.createElement("div"); detail.className="slot-inspector"; detail.setAttribute("aria-live","polite");
  const caption = document.createElement("p"); caption.className = "hint";
  const print = document.createElement("a"); print.textContent="Print / save PDF ↗"; print.className="text-button"; print.target="_blank"; print.rel="noopener";
  const json = document.createElement("a"); json.textContent="Download plan JSON ↓"; json.className="text-button";
  tools.append(mode,print,json); canvas.before(tools,caption); canvas.after(slider,detail);
  canvas.tabIndex=0; canvas.setAttribute("role","group"); canvas.setAttribute("aria-label","Interactive plan chart. Use left and right arrows to inspect intervals, or use the slider below.");
  let selected=0;
  const palette = [["load_kw","Home","#8a968b"],["solar_kw","Solar","#b6993c"],["ev_kw","EV","#527ba8"],["battery_charge_kw","Battery in","#36947b"],["battery_discharge_kw","Battery out","#ac6989"],["grid_import_kw","Grid import","#103e36"],["grid_export_kw","Grid export","#9b783d"]];
  const legend=canvas.parentElement.querySelector(".legend"); legend.replaceChildren();
  const visible=new Set(palette.map(p=>p[0]));
  palette.forEach(([key,title,color])=>{
    const label=document.createElement("label"), input=document.createElement("input"); input.type="checkbox";input.checked=true;
    label.dataset.series = key;
    input.addEventListener("change",()=>{if(input.checked)visible.add(key);else visible.delete(key);drawChart();});
    label.append(input,document.createTextNode(title));legend.append(label);
  });
  function inspect(index) {
    if(!currentPlan)return;
    selected=Math.max(0,Math.min(currentPlan.schedule.length-1,index));slider.value=selected;drawChart();
  }
  canvas.addEventListener("pointermove",e=>{
    const r=canvas.getBoundingClientRect(); inspect(Math.floor((e.clientX-r.left-48)/(r.width-64)*currentPlan?.schedule.length));
  });
  canvas.addEventListener("keydown",e=>{
    if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
    e.preventDefault();inspect(e.key==="Home"?0:e.key==="End"?currentPlan.schedule.length-1:selected+(e.key==="ArrowRight"?1:-1));
  });
  slider.addEventListener("input",()=>inspect(Number(slider.value)));mode.addEventListener("change",()=>drawChart());
  drawChart=function(){
    if(!currentPlan)return;
    const rows=currentPlan.schedule; selected=Math.max(0,Math.min(rows.length-1,Number.isFinite(selected)?selected:0));
    slider.max=rows.length-1;slider.value=selected;
    print.href=`/api/plans/${currentPlan.id}/report`;json.href=`/api/plans/${currentPlan.id}/json`;
    const stale=$("plan-results").classList.contains("is-stale");
    print.title=json.title=stale?"Exports the saved plan, not your unsaved changes":"Exports this saved plan";
    const row=rows[selected];
    const time=new Date(row.start).toLocaleString("en-GB",{timeZone:"Europe/Brussels",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit",timeZoneName:"shortOffset"});
    detail.replaceChildren();
    const title=document.createElement("strong");title.textContent=time;detail.append(title);
    const vals=[...palette.map(([k,t])=>[t,`${row[k].toFixed(2)} kW`]),["Battery stored",`${row.battery_kwh.toFixed(2)} kWh`],["Buying",`${row.import_eur_kwh.toFixed(4)} EUR/kWh`],["Export",`${row.export_eur_kwh.toFixed(4)} EUR/kWh`]];
    for(const [label,value] of vals){const cell=document.createElement("span");cell.textContent=`${label}: ${value}`;detail.append(cell);}
    const ratio=devicePixelRatio||1,w=canvas.getBoundingClientRect().width,h=300;
    if(w<=0)return;
    canvas.width=w*ratio;canvas.height=h*ratio;const ctx=canvas.getContext("2d");ctx.scale(ratio,ratio);
    const series=mode.value==="battery"?[["battery_kwh","Stored","#36947b"]]:mode.value==="price"?[["import_eur_kwh","Buying","#103e36"],["export_eur_kwh","Export","#9b783d"]]:palette.filter(([key])=>visible.has(key));
    legend.hidden=mode.value!=="power";
    caption.textContent = mode.value === "price" ? "Dark green: buying rate. Gold: export rate. Exact values appear in the interval inspector." : mode.value === "battery" ? "Stored battery energy at the end of each interval, in kWh." : "Toggle the flows above. The dashed line marks your total grid import limit.";
    const all=rows.flatMap(r=>series.map(([key])=>r[key]));
    const low=Math.min(0,...all), high=Math.max(0.001,...all,mode.value==="power"?currentPlan.household.grid_import_kw:0),spread=(high-low)*1.1;
    const x=i=>48+i/rows.length*(w-64),y=v=>262-(v-low)/spread*235;
    ctx.font="11px system-ui";ctx.fillStyle="#667870";
    for(let i=0;i<5;i++){const v=low+i*spread/4;ctx.strokeStyle="#e3e9e3";ctx.beginPath();ctx.moveTo(48,y(v));ctx.lineTo(w-16,y(v));ctx.stroke();ctx.fillText(v.toFixed(mode.value==="price"?3:1),0,y(v)+4);}
    if(mode.value==="power"){ctx.setLineDash([4,4]);ctx.strokeStyle="#a5aaa5";ctx.beginPath();ctx.moveTo(48,y(currentPlan.household.grid_import_kw));ctx.lineTo(w-16,y(currentPlan.household.grid_import_kw));ctx.stroke();ctx.setLineDash([]);}
    for(const [key,,color] of series){ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();rows.forEach((r,i)=>{if(!i)ctx.moveTo(x(i),y(r[key]));else ctx.lineTo(x(i),y(r[key]));ctx.lineTo(x(i+1),y(r[key]));});ctx.stroke();}
    ctx.fillStyle="#667870";for(let i=0;i<rows.length;i+=16)ctx.fillText(rows[i].local_time.slice(0,5),x(i)-10,287);
    ctx.strokeStyle="#103e36";ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x(selected),15);ctx.lineTo(x(selected),265);ctx.stroke();
  };
  new ResizeObserver(()=>drawChart()).observe(canvas);
})();
