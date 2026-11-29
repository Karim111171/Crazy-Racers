const CR=require('../engine.js');
const board=require('../board.json');
const strat=process.argv[2]?process.argv[2].split(','):['none','amateur','pro','none'];
const N=+process.argv[3]||50, races=+process.argv[4]||7, laps=+process.argv[5]||5;
const colors=['orange','green','yellow','red','blue','purple'];
const stats=strat.map(()=>({champ:0,pts:0,cash:0,wins:0}));
let roundsTotal=0,raceCount=0,capHits=0,t0=Date.now(),bank=0;
(async()=>{
for(let g=0;g<N;g++){
  const rng=CR.mulberry32(1000+g);
  // rotate seats so seat position does not bias strategy
  const seats=strat.map((s,i)=>strat[(i+g)%strat.length]);
  const game=CR.createGame({board,rng,noLog:true,rules:{races,laps},
    players:seats.map((s,i)=>({name:'P'+i+'-'+s,color:colors[i],agent:CR.makeBot(s,rng),isBot:true}))});
  game.G.players.forEach(p=>{p._s=seats[p.id];});
  const orig=game.G;
  const hooks={};
  const final=await game.runChampionship();
  const G=game.G;
  G.players.forEach(p=>{const k=strat.indexOf(p._s); /* index of first occurrence */});
  // aggregate per strategy name
  const byS={};
  G.players.forEach(p=>{(byS[p._s]=byS[p._s]||{pts:0,cash:0,n:0}); byS[p._s].pts+=p.points; byS[p._s].cash+=p.cash; byS[p._s].n++;});
  const champ=final[0]._s;
  global.agg=global.agg||{};
  for(const s of Object.keys(byS)){ const a=global.agg[s]=global.agg[s]||{champ:0,pts:0,cash:0,n:0}; a.pts+=byS[s].pts; a.cash+=byS[s].cash; a.n+=byS[s].n; }
  global.agg[champ].champ++;
  raceCount+=G.race;
}
console.log('time',Date.now()-t0,'ms');
for(const [s,a] of Object.entries(global.agg)) console.log(s.padEnd(8),'champion%',(100*a.champ/N).toFixed(1),'avg pts',(a.pts/a.n).toFixed(1),'avg cash',Math.round(a.cash/a.n));
})().catch(e=>{console.error('ERR',e);process.exit(1)});
