import {test} from "node:test";
import assert from "node:assert/strict";
import {reconcile, fillGeneration, generationSteps} from "./lib/generation.mjs";
const fields = ["hydro", "wind", "gas", "coal", "nuclear", "solar", "other"];
test("Mevcut veriye ve sıfıra dokunmadan yalnız boş yakıtı tamamlar",()=>{
 const a={gas:[null,0,3], wind:[1,1,1]}, b={gas:[2,8,9]};
 assert.equal(fillGeneration(a,b),1);
 assert.equal(fillGeneration(a,b),0);
 assert.deepEqual(a.gas,[2,0,3]);
});
test("Yalnız eski yayın temizlenir ve işaretli sıfırlar tekrarlanmaz",()=>{
 const sample={meta:{date:"2026-12-05"},zones:{BE:{generation:{coal:[0,8]}},AT:{generation:{gas:[3,5],nuclear:[0,null]}}}};
 const day=reconcile(structuredClone(sample),true);
 assert.deepEqual(day.zones.BE.generation.coal,[null,8]);
 assert.deepEqual(reconcile(sample).zones.BE.generation.coal,[0,8]);
 assert.deepEqual(day.meta.capacityZeros["AT.nuclear"],[0,1]);
 assert.deepEqual(reconcile(structuredClone(day),true),day);
});
import {convert} from "./lib/energinet.mjs";
test("Energinet termik üretimi bir kez sayar, iki bölge ve üç dilim gerekir",()=>{
 const rows = [0,5,10].flatMap(m=>["DK1","DK2"].map(PriceArea=>({
   PriceArea,Minutes5UTC:"2026-12-03T00:"+String(m).padStart(2,"0")+":00",
   OffshoreWindPower:2,OnshoreWindPower:3,SolarPower:0,ProductionGe100MW:5,ProductionLt100MW:7})));
 const start=Date.parse("2026-12-03T00:00Z");
 const gen=convert([...rows,rows[0]],fields,start,1,15).zone.generation;
 assert.equal(gen.gas[0],null);
 assert.equal(gen.coal[0],null);
 assert.equal(gen.solar[0],0);
 assert.equal(gen.other[0],24);
 assert.equal(convert(rows.slice(1),fields,start,1,15).zone,null);
});

import {convertGeneration} from "./lib/epias.mjs";
test("EPİAŞ tür vermezse boş, bildirdiği 0 ve pozitif ölçüm korunur", () => {
 const h = h => "2026-12-08T0"+h+":00:00+03:00";
 const items = [{date:h(0),naturalGas:2},{date:h(1),naturalGas:1,nuclear:0},{date:h(2),naturalGas:1,nuclear:8}];
 const z = convertGeneration(items, ["nuclear","gas"],Date.parse(h(0)),3,60);
 assert.deepEqual(z.generation.nuclear,[null,0,8]);
 assert.deepEqual(z.generation.gas,[2,1,1]);
});
test("Eski günün işaretleri korunur, tam kesinti tekrar üretim sayılmaz",()=>{
 const nl=Object.fromEntries(fields.map(k=>[k,Array(96).fill(0)]));
 const day={meta:{date:"2026-12-08",generationPolicy:2,capacityZeros:{"AT.nuclear":[0]}},
   zones:{NL:{generation:nl},PT:{generation:{coal:[null],gas:[3]}},TR:{generation:{nuclear:[0],gas:[3]}}}};
 const out=reconcile(day,true);
 assert.deepEqual(out.meta.capacityZeros,{"PT.coal":[0],"TR.nuclear":[0],"AT.nuclear":[0]});
 assert.equal(nl.nuclear[37],null);
 assert.equal(nl.nuclear[36],0);
 assert.deepEqual(reconcile(structuredClone(out),true),out);
});

import {splitDanishGeneration, restoreDanishGeneration} from "./lib/dk-hours.mjs";
function denmark() {
  return {meta:{date:"2026-12-23",generationPolicy:3,attribution:[{id:"energinet"}]},
    zones:{DK:{generation:Object.fromEntries(fields.map(k=>[k,Array(96).fill(k==="other" ? 1350 : null)]))}}};
}
test("Saatlik yakıtı bir kez ayırır, önceki toplamı saklar ve ilk yayının hidroelektrik sıfırını kullanmaz",()=>{
  const day=denmark(), original=structuredClone(day);
  reconcile(day);
  const first=structuredClone(day);
  const gen=day.zones.DK.generation;
  assert.equal(Object.keys(day.meta.dkSaat).length,24);
  assert.ok(gen.hydro.every(v=>v==null));
  assert.ok(gen.coal.every(Number.isFinite) && gen.gas.every(Number.isFinite));
  assert.deepEqual(reconcile(day),first);
  restoreDanishGeneration(day);
  assert.deepEqual(day,original);
});
test("Bağımsız değer, örnek gün ve değişmiş saat korunur",()=>{
  const day=denmark(), gen=day.zones.DK.generation;
  gen.gas[1]=47;
  gen.hydro[7]=1;
  splitDanishGeneration(day);
  assert.equal(gen.other[0],1350);
  assert.equal(gen.hydro[7],1);
  gen.coal[13]=-1;
  assert.throws(()=>restoreDanishGeneration(day));
  const sample=denmark();
  sample.meta.sample=true;
  splitDanishGeneration(sample);
  assert.equal(sample.meta.dkSaat,undefined);
});

import {fuelHours} from "./lib/energinet.mjs";
import {mergeHours} from "./lib/dk-hours.mjs";
const at = Date.parse("2026-12-24T21:00Z");
const fuel = (h,PriceArea,v={}) => ({TimeUTC:new Date(at+h*3600000).toISOString().slice(0,19),PriceArea,Version:"Initial",HydroPower:0,
  FossilHardCoal:80.04,FossilGas:70,Biomass:200,Biogas:100,Waste:50,FossilOil:1,...v});
test("Energinet yakıtları iki bölgenin aynı sürümünden toplanır; ilk yayının hidroelektriği kesin kayıttan gelir",()=>{
 const rows=[fuel(0,"DK1"),fuel(0,"DK2"),
   fuel(1,"DK1"),fuel(1,"DK2",{Version:"Preliminary"}),
   fuel(2,"DK1"),fuel(2,"DK2"),fuel(2,"DK1",{Version:"Preliminary",FossilGas:90,HydroPower:1.5}),fuel(2,"DK2",{Version:"Preliminary",FossilGas:90}),
   fuel(3,"DK1",{FossilGas:null}),fuel(3,"DK2"),fuel(24,"DK1"),fuel(24,"DK2")];
 const settled=["DK1","DK2"].map(PriceArea=>({HourUTC:"2026-12-24T21:00:00",PriceArea,HydroPowerMWh:PriceArea==="DK1"?1.44:0}));
 const out=fuelHours(rows,settled,at);
 assert.equal(out.length,24);
 assert.deepEqual(out[0],["Initial",160.1,140,702,1.4,"Settlement"]);
 assert.equal(out[1],null);
 assert.deepEqual(out[2],["Preliminary",160.1,180,702,1.5,"Preliminary"]);
 assert.equal(out[3],null);
 assert.deepEqual(fuelHours(rows,[],at)[0].slice(4),[null,null]);
 assert.equal(fuelHours([],[],at),null);
});
test("Tamamlamada yalnız eksik saat ve hidroelektrik eklenir, yeniden toplamada saat yenilenir",()=>{
 const old=[["Initial",1,2,3,null,null],null,["Initial",4,5,6,1,"Settlement"]];
 const fresh=[["Preliminary",7,7,7,2,"Preliminary"],["Initial",8,8,8,null,null],["Preliminary",9,9,9,null,null]];
 assert.deepEqual(mergeHours(old,fresh),{gained:2,rows:[["Initial",1,2,3,2,"Preliminary"],["Initial",8,8,8,null,null],["Initial",4,5,6,1,"Settlement"]]});
 assert.deepEqual(mergeHours(old,fresh,true).rows,[fresh[0],fresh[1],["Preliminary",9,9,9,1,"Settlement"]]);
 assert.deepEqual(mergeHours(old,null),{gained:0,rows:old});
 assert.deepEqual(mergeHours(undefined,fresh),{gained:3,rows:fresh});
});
test("Dosyadaki yakıt saatleri uygulanır; tek çeyreği eksik saat de ayrılır ve geri alınır",()=>{
 const day=denmark();
 day.meta.date="2026-12-25";
 day.zones.DK.generation.other[7]=null;
 day.meta.dkHours=[null,["Initial",80,70,350,null,null],...Array(22).fill(null)];
 const original=structuredClone(day), gen=day.zones.DK.generation;
 splitDanishGeneration(day);
 assert.deepEqual(gen.coal.slice(3,9),[null,80,80,80,80,null]);
 assert.deepEqual(gen.other.slice(3,9),[1350,1200,1200,1200,null,1350]);
 restoreDanishGeneration(day);
 assert.deepEqual(day,original);
});
test("İlk yayında Diğer, ölçülen termik toplamdan kömür ve gaz çıkarılarak bulunur; sonraki aşamada tablonun değeridir",()=>{
 const day=denmark();
 day.meta.date="2026-12-25";
 day.zones.DK.generation.other.splice(0,8,1000,1010,1020,100,1000,1010,1020,100);
 day.meta.dkHours=[["Initial",80,70,1500,null,null],["Preliminary",80,70,900,1,"Preliminary"],...Array(22).fill(null)];
 const original=structuredClone(day), gen=day.zones.DK.generation;
 splitDanishGeneration(day);
 assert.deepEqual(gen.other.slice(0,8),[850,860,870,0,900,900,900,900]);
 restoreDanishGeneration(day);
 assert.deepEqual(day,original);
});
test("Energinet'te sonraki dilimler varken eksik kalan tek beş dakika çeyreği boş bırakmaz",()=>{
 const start=Date.parse("2026-12-03T00:00Z");
 const slice=(m,v)=>["DK1","DK2"].map(PriceArea=>({PriceArea,Minutes5UTC:new Date(start+m*60000).toISOString().slice(0,19),
   OffshoreWindPower:0,OnshoreWindPower:v,SolarPower:0,ProductionGe100MW:0,ProductionLt100MW:1}));
 const wind=(...minutes)=>convert(minutes.flatMap(m=>slice(m,m<15?10:20)),fields,start,3,15).zone.generation.wind;
 assert.deepEqual(wind(0,5,15,20,25),[20,40,null]);
 assert.deepEqual(wind(0,15,20,25,30,35),[null,40,null]);
});
test("İncelenen türde santrali olmayan ülke 23 Aralık'tan sonra da sıfır gösterir, ölçüm gelirse gösterilmez",()=>{
 const none=()=>[null,null];
 const day={meta:{date:"2026-12-28"},zones:{CY:{generation:{hydro:none(),coal:none(),nuclear:none(),solar:[3,null]}},
   ME:{generation:{gas:none(),solar:none(),hydro:[5,6]}},DE:{generation:{nuclear:[null,7],gas:[1,1]}}}};
 const {zones:{CY,ME,DE},meta}=reconcile(day);
 assert.deepEqual([CY.generation.hydro,CY.generation.coal,CY.generation.nuclear],[[0,null],[0,null],[0,null]]);
 assert.deepEqual([ME.generation.gas,ME.generation.solar],[[0,0],[null,null]]);
 assert.deepEqual(DE.generation.nuclear,[null,7]);
 assert.deepEqual(meta.capacityZeros["ME.gas"],[0,1]);
});
test("Belçika'nın kömürü, Arnavutluk'un gazı ve rüzgârı santral olmadığı için sıfır yazılır; Norveç ve İsveç kömürü boş kalır",()=>{
 const gen=(ids)=>({generation:{hydro:[5,null],...Object.fromEntries(ids.map(id=>[id,[null,null]]))}});
 const day={meta:{date:"2026-12-10"},zones:{BE:gen(["coal"]),AL:gen(["gas","wind"]),NO:gen(["coal"]),SE:gen(["coal"])}};
 const {zones,meta}=reconcile(day);
 assert.deepEqual([zones.BE.generation.coal,zones.AL.generation.gas,zones.AL.generation.wind],[[0,null],[0,null],[0,null]]);
 assert.deepEqual([zones.NO.generation.coal,zones.SE.generation.coal],[[null,null],[null,null]]);
 assert.deepEqual(meta.capacityZeros,{"BE.coal":[0],"AL.gas":[0],"AL.wind":[0]});
});
