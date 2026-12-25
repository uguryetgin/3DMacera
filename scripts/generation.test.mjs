import {test} from "node:test";
import assert from "node:assert/strict";
import {convertPublicPower} from "./lib/energy-charts.mjs";
import {reconcile, fillGeneration, generationSteps} from "./lib/generation.mjs";
const fields = ["hydro", "wind", "gas", "coal", "nuclear", "solar", "other"];
test("Yayımlanmayan grup boş, açık sıfır geçerli ve eksik bileşen kısmi toplam yaratmaz",()=>{
 const j={license:"CC BY 4.0",unit:"MW",interval_minutes:15,
 series:["wind_onshore","wind_offshore","fossil_gas"].map(id=>({id})),
 data:[{timestamp:"2026-12-06T00:00Z",values:{wind_onshore:0,wind_offshore:0,fossil_gas:10}},
 {timestamp:"2026-12-06T00:15Z",values:{wind_onshore:5,fossil_gas:0}}]};
 const {zone}=convertPublicPower(j,fields,Date.parse(j.data[0].timestamp),2,15);
 assert.equal(generationSteps(zone.generation),2);
 assert.deepEqual(zone.generation.wind,[0,null]);
 assert.deepEqual(zone.generation.coal,[null,null]);
 assert.deepEqual(zone.generation.gas,[10,0]);
});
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
