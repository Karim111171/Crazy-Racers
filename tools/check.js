const CR=require('../engine.js');
const board=require('../board.json');
const colors=['orange','green','yellow','red','blue','purple'];
const counts={};let rounds=[],maxHand=0,negCash=0;
(async()=>{
for(let g=0;g<30;g++){
  const rng=CR.mulberry32(77+g);
  const strat=['none','amateur','pro','amateur','none','pro'].slice(0,2+g%5);
  const hooks={log:m=>{const k=m.replace(/P\d-\w+/g,'X').replace(/[0-9]+/g,'#').slice(0,38);counts[k]=(counts[k]||0)+1;},
    emit:(t,d,G)=>{ if(t==='raceEnd') rounds.push(G.round); G.players.forEach(p=>{maxHand=Math.max(maxHand,p.hand.length); if(p.cash<0)negCash++;}); }};
  const game=CR.createGame({board,rng,noLog:true,hooks,rules:{races:3,laps:3},
    players:strat.map((s,i)=>({name:'P'+i+'-'+s,color:colors[i],agent:CR.makeBot(s,rng)}))});
  await game.runChampionship();
}
console.log('races',rounds.length,'avg rounds',(rounds.reduce((a,b)=>a+b,0)/rounds.length).toFixed(1),'max rounds',Math.max(...rounds),'maxHand',maxHand,'negCash',negCash);
Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,40).forEach(([k,v])=>console.log(v,k));
})().catch(e=>{console.error('ERR',e);process.exit(1)});
