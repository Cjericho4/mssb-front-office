import test from "node:test";
import assert from "node:assert/strict";
import {enroll} from "../ui/league.mjs";
import {createSeason,saveClub,recordGame,standings,schedule,trade,totals,validateBook} from "../ui/league-book.mjs";

const hudSha256 = "f".repeat(64);
function team(code) {
  const t = enroll({format:"mssb-tournament-team-v1",player:code,rows:Array.from({length:9},
    (_,pos)=>({source:2,pos,captain:pos===0,star:false,label:code+pos}))},
  {displayName:code,abbreviation:code,uniformId:"road",primaryColor:"#223344",secondaryColor:"#ffaabb"});
  t.rows.forEach((p,i)=>p.number=String(i).padStart(2,"0"));
  return t;
}

function fixture() {
  const a=team("EAS"), h=team("WES");
  const book = schedule(saveClub(saveClub(createSeason("Spring"),a),h),a.league.teamId,h.league.teamId,"Round one");
  const hud = {GameID:"2,004","Event Num":"0b","Home Score":1,"Away Score":0};
  const final = {format:"rio-broadcast-v1",gameOver:true,phase:"frame",hudSha256,hud};
  const stats = {};
  const report = {GameID:"2004", "Loaded from HUD":1, "Quitter Team":"None",Events:[{"Event Num":0}],
    "Home Score":1,"Away Score":0,"Character Game Stats":stats};
  const manifest = {format:"mssb-matchup-v1",hudSha256,isoSha256:"a".repeat(64)};
  const slots = ["Mario","Luigi","DK","Diddy","Peach","Daisy","Yoshi","Baby Mario","Baby Luigi",
    "Bowser","Wario","Waluigi","Koopa(G)","Toad(R)","Boo","Toadette","Shy Guy(R)","Birdo"];
  for (const [team,label,offset] of [[a,"Away",0],[h,"Home",9]]) {
    const players = team.rows.map((r,i)=>{
      const key = label+" Roster "+i;
      const charId = offset+i;
      hud[key]={RosterID:i,CharID:slots[charId]};
      stats[key]={...hud[key],"Offensive Stats":{"At Bats":1,Hits:i===0?1:0,Homeruns:0,RBI:0,"Walks (4 Balls)":0},
        "Defensive Stats":{"Outs Pitched":0,Strikeouts:0}};
      return {playerId:r.playerId,number:r.number,displayName:r.label,sourceCharId:2,charId};
    });
    manifest[label.toLowerCase()]={teamId:team.league.teamId,players};
  }
  return {book,id:book.games[0].id,files:[manifest,final,report],a,h};
}

test("18 copies of one source keep distinct stats across a trade and a restore",()=>{
  const {book,id,files,a,h}=fixture();
  const scored = recordGame(book,id,files);
  const saved = JSON.stringify(scored);
  const moved = trade(scored,a.league.teamId,1,h.league.teamId,2);
  assert.equal(moved.teams[1].rows[2].playerId,a.rows[1].playerId);
  assert.equal(moved.teams[1].rows[2].pos,2);
  assert.equal(moved.teams[1].rows[2].number,"01");
  assert.deepEqual(totals(moved),totals(validateBook(JSON.parse(saved))));
  assert.equal(totals(moved).length,18);
  assert.equal(totals(moved).find(r=>r.id===a.rows[0].playerId).hits,1);
  assert.equal(totals(moved).find(r=>r.id===a.rows[1].playerId).hits,0);
  assert.equal(JSON.stringify(scored),saved);
  assert.equal(standings(moved)[0].team.teamId,h.league.teamId);
  assert.equal(book.games[0].result,undefined);
});

test("a second game adds totals once and counts a tie",()=>{
  const {book,id,files,a,h}=fixture();
  const next = schedule(recordGame(book,id,files),a.league.teamId,h.league.teamId,"Rematch");
  const gid=next.games[1].id;
  assert.throws(()=>recordGame(next,gid,files),/already/);
  files[1].hud.GameID=files[2].GameID="2005";
  files[1].hud["Home Score"]=files[2]["Home Score"]=0;
  const result=recordGame(next,gid,files);
  assert.equal(standings(result)[0].ties,1);
  assert.equal(totals(result)[0].hits,2);
  assert.equal(totals(result)[0].games,2);
});

test("reject stale games, missing players, mismatched slots and malformed numbers",()=>{
  for (const change of [
    ([m])=>m.hudSha256="0".repeat(64),
    ([m])=>m.away.players.reverse(),
    ([m])=>m.home.players[0].charId=1,
    ([m])=>m.home.players[0].number="31",
    ([,f])=>f.hud.GameID="2005",
    ([,f])=>f.hud["Away Roster 0"].CharID="DK",
    ([,f])=>f.gameOver=false,
    ([,,r])=>r["Home Score"]=0,
    ([,,r])=>r["Quitter Team"]="Home",
    ([,,r])=>r["Character Game Stats"]["Home Roster 3"].RosterID=9,
    ([,,r])=>r["Character Game Stats"]["Home Roster 3"]["Offensive Stats"].Hits=-1,
    ([,,r])=>delete r["Character Game Stats"]["Away Roster 6"],
  ]) {
    const {book,id,files}=fixture();
    change(files);
    assert.throws(()=>recordGame(book,id,files));
  }
});

test("one-way transfers, duplicate signings and incompatible kits",()=>{
  const {book,a,h}=fixture();
  const from=a.league.teamId,to=h.league.teamId;
  assert.throws(()=>schedule(book,from,from,"Round 2"));
  assert.throws(()=>trade(book,from,0,to,1),/captains/);
  const extra=team("NOR");
  extra.rows[0].playerId=a.rows[0].playerId;
  assert.throws(()=>saveClub(book,extra),/already/);
  a.rows[1].textures={"test.png":"fixture"};
  h.fittedJerseys=[2];
  assert.throws(()=>trade(book,from,1,to,2),/painted/);
  delete h.fittedJerseys;
  h.rows[2]={source:null,pos:2,captain:false,star:false};
  const moved=trade(book,from,1,to,2);
  assert.equal(moved.teams[0].rows[1].source,null);
  assert.deepEqual(moved.teams[1].rows[2].textures,a.rows[1].textures);
});

test("native draft binds both clubs after reversing sides and batting order",()=>{
  const {book,id,files:[doc,final,report]} = fixture();
  const manifest = {format:"mssb-native-league-v1",teams:[doc.home,doc.away]};
  final.hudSha256 = "";
  report["Loaded from HUD"] = 0;
  for (const [side,roster] of [["Home",doc.away],["Away",doc.home]]) {
    roster.players.slice().reverse().forEach((p,i)=>{
      const key=side+" Roster "+i;
      const meta={LeagueTeamID:roster.teamId,LeaguePlayerID:p.playerId,LeagueCharID:2,
        LeaguePlayerName:p.displayName,JerseyNumber:p.number,CharID:"DK",
        LeagueClub:side==="Home"?"EAS":"WES"};
      Object.assign(final.hud[key],meta);
      Object.assign(report["Character Game Stats"][key],meta);
    });
  }
  const save=()=>recordGame(book,id,[manifest,final,report]);
  const saved=save();
  assert.equal(saved.games[0].result.away,1);
  assert.equal(totals(saved).length,18);
  assert.equal(totals(saved).find(p=>p.id===doc.home.players[8].playerId).hits,1);
  assert.equal(totals(saved).find(p=>p.id===doc.home.players[0].playerId).hits,0);
  const row=report["Character Game Stats"]["Away Roster 0"];
  row.LeaguePlayerID=doc.away.players[8].playerId;
  assert.throws(save,/native draft identity/);
  row.LeaguePlayerID=doc.home.players[8].playerId;
  report["Loaded from HUD"]=1;
  assert.throws(save,/completed game/);
});

import {ownersAt,lockSeason,setReserve,rotateReserve,setVenue,stadiumFor,stadiums,proposeTrade,executeTrade,
  vetoTrade,closeTrades,setHands} from "../ui/league-book.mjs";

test("v1 migration credits original clubs after a trade without editing the backup",()=>{
  const {book,id,files,a,h}=fixture();
  const moved=trade(recordGame(book,id,files),a.league.teamId,0,h.league.teamId,0);
  const old={format:"mssb-league-season-v1",id:book.id,name:book.name,teams:moved.teams,games:moved.games};
  for (const line of old.games[0].result.lines) delete line.teamId;
  const restored=validateBook(old);
  assert.equal(old.games[0].result.lines[0].teamId,undefined);
  assert.equal(restored.games[0].result.lines[0].teamId,a.league.teamId);
  assert.equal(restored.games[0].result.lines[9].teamId,h.league.teamId);
  assert.deepEqual(restored,validateBook(JSON.parse(JSON.stringify(restored))));
  restored.games[0].result.lines[0].teamId=h.league.teamId;
  assert.throws(()=>validateBook(restored),/individual/);
});

test("locked draft permits lineup and superstar edits, blocks silent player replacement",()=>{
  const {book,a}=fixture();
  a.rows[2].stats={speed:3};
  const locked=lockSeason(book);
  const edited=structuredClone(a);
  edited.rows.reverse();
  edited.rows[0].star=true;
  edited.rows[0].number="09";
  edited.rows[0].label="New name";
  saveClub(locked,edited);
  for (const change of [r=>r.source=3,r=>r.playerId=team("NEW").rows[1].playerId,r=>r.stats.speed++]) {
    const sheet=structuredClone(a);
    change(sheet.rows[2]);
    assert.throws(()=>saveClub(locked,sheet),/locked/);
  }
  assert.throws(()=>saveClub(locked,team("NEW")),/locked/);
  assert.equal(saveClub(book,team("NEW")).teams.length,3);
});

test("career totals follow one of 18 copies across clubs and changed batting order",()=>{
  const {book,id,files,a,h}=fixture();
  const from=a.league.teamId,to=h.league.teamId;
  const scored=recordGame(lockSeason(book),id,files);
  const moved=trade(scored,from,0,to,0);
  const again=schedule(saveClub(moved,{...moved.teams[1],rows:moved.teams[1].rows.slice().reverse()}),from,to,"Next");
  const [manifest,final,report]=files;
  for (const [side,team] of [["away",again.teams[0]],["home",again.teams[1]]]) {
    manifest[side].players.forEach((p,i)=>{
      const {playerId,label,number}=team.rows[i];
      Object.assign(p,{playerId,displayName:label,number});
    });
  }
  final.hud.GameID=report.GameID="2005";
  report["Character Game Stats"]["Home Roster 8"]["Offensive Stats"].Hits=1;
  const restored=validateBook(JSON.parse(JSON.stringify(recordGame(again,again.games[1].id,files))));
  const playerId=a.rows[0].playerId;
  const hits=teamId=>totals(restored,teamId).find(p=>p.id===playerId).hits;
  assert.deepEqual([hits(),hits(from),hits(to)],[2,1,1]);
  assert.equal(totals(restored).length,18);
  restored.trades.length=0;
  assert.throws(()=>validateBook(restored),/locked/);
});

function allStar(size=2) {
  let book=createSeason("Season 3",{allStar:true});
  for (let i=0;i<size;i++) {
    const t=team("T"+i);
    if (!i) t.rows[0].source=9;
    const id=t.league.teamId;
    book=saveClub(book,t);
    const reserve={...team("SUB").rows[1],number:"09",label:"Reserve "+i,stats:{speed:4}};
    book=setReserve(book,id,reserve);
    book=setVenue(book,id,i===0?"wild":i===1?"fixed":"flex",i<2?stadiums[i]:undefined);
  }
  return lockSeason(book,{bowserId:book.teams[0].rows[0].playerId});
}

test("14 complete clubs retain all 140 identities through rotation, three-way trade and restore",()=>{
  let book=allStar(14);
  const [a,b,c]=book.teams.map(t=>t.league.teamId);
  const sub=book.reserves[a];
  book=setHands(book,sub.playerId,0,1);
  book=rotateReserve(book,a,2);
  assert.equal(book.teams[0].rows[2].playerId,sub.playerId);
  assert.equal(book.reserves[a].number,"02");
  const moves=[{from:a,to:b,playerId:sub.playerId},{from:b,to:c,playerId:book.reserves[b].playerId},
    {from:c,to:a,playerId:book.teams[2].rows[3].playerId}];
  assert.throws(()=>proposeTrade(book,moves.slice(1)),/equal/);
  const pending=proposeTrade(book,moves), id=pending.proposals[0].id;
  assert.deepEqual(pending.teams,book.teams);
  assert.throws(()=>executeTrade(vetoTrade(pending,id),id),/pending/);
  assert.throws(()=>executeTrade(closeTrades(pending),id),/deadline/);
  const done=executeTrade(pending,id);
  assert.throws(()=>executeTrade(done,id),/pending/);
  const copy=validateBook(JSON.parse(JSON.stringify(done)));
  assert.equal(new Set(copy.teams.flatMap(t=>[...t.rows,copy.reserves[t.league.teamId]].map(r=>r.playerId))).size,140);
  assert.equal(copy.reserves[b].playerId,sub.playerId);
  assert.deepEqual(copy.reserves[b].stats,sub.stats);
  assert.deepEqual(copy.hands[sub.playerId],{bat:0,field:1});
  for (const corrupt of [x=>delete x.reserves[b],x=>x.reserves[b].playerId=x.teams[1].rows[0].playerId,
    x=>x.hands[sub.playerId].field=2,x=>x.trades.pop(),x=>x.venues[a].stadium="Toy Field",
    x=>x.teams[0].rows[0].captain=false,x=>x.locked=false]) {
    const bad=structuredClone(copy);
    corrupt(bad);
    assert.throws(()=>validateBook(bad));
  }
});

test("Bowser stays active captain and stadium rights move atomically",()=>{
  const book=allStar(3);
  const [a,b,c]=book.teams.map(t=>t.league.teamId);
  assert.throws(()=>rotateReserve(book,a,0),/Bowser/);
  assert.throws(()=>setVenue(book,a,"wild",stadiums[2]),/Wild Card/);
  assert.throws(()=>stadiumFor(book,c,"Toy Field"),/Flex/);
  assert.equal(stadiumFor(book,c,stadiums[3]),stadiums[3]);
  const moves=[{from:a,to:b,playerId:book.bowserId},{from:b,to:a,playerId:book.reserves[b].playerId},
    {from:a,to:b,stadium:true},{from:b,to:a,stadium:true}];
  assert.throws(()=>proposeTrade(book,moves),/Bowser/);
  const pending=proposeTrade(rotateReserve(book,b,1),moves);
  const done=executeTrade(pending,pending.proposals[0].id);
  assert.deepEqual(done.teams[1].rows.filter(r=>r.captain).map(r=>r.playerId),[book.bowserId]);
  assert.equal(stadiumFor(done,a),stadiums[1]);
  assert.equal(stadiumFor(done,b),stadiums[0]);
  const changed=setVenue(done,b,"wild",stadiums[4]);
  assert.equal(stadiumFor(changed,b),stadiums[4]);
  assert.throws(()=>setVenue(changed,b,"wild",stadiums[5]),/Wild Card/);
});

test("stock 52-bit IDs survive restore and rehearsal stats stay separate",()=>{
  const {book,id,files}=fixture();
  const saved=recordGame(book,id,files);
  const result=saved.games[0].result;
  delete result.hudSha256;
  delete result.isoSha256;
  Object.assign(result,{stock:true,gameId:"fffffff001abc",rehearsal:true});
  validateBook(saved);
  assert.deepEqual(totals(saved),[]);
  assert.equal(standings(saved)[0].wins,0);
  result.rehearsal=false;
  assert.equal(totals(saved).length,18);
  result.gameId+="1";
  assert.throws(()=>validateBook(saved),/result/);
});

test("a deferred stadium exchange cannot silently change its terms",()=>{
  const book=allStar(3);
  const [a,b,c]=book.teams.map(t=>t.league.teamId);
  const swap=(from,to)=>[{from,to,stadium:true},{from:to,to:from,stadium:true}];
  const first=proposeTrade(book,swap(a,b));
  const second=proposeTrade(first,swap(c,b));
  const done=executeTrade(second,second.proposals[1].id);
  assert.throws(()=>executeTrade(done,first.proposals[0].id),/stadium has changed/);
  assert.equal(stadiumFor(done,b,stadiums[4]),stadiums[4]);
  assert.equal(stadiumFor(done,c),stadiums[1]);
  const restored=validateBook(JSON.parse(JSON.stringify(done)));
  restored.trades.pop();
  assert.throws(()=>validateBook(restored),/executed trade history/);
});

test("replay ownership on either side of a trade without applying future moves",()=>{
  const book=allStar(3);
  const [a,b,c]=book.teams.map(t=>t.league.teamId);
  const playerId=book.reserves[a].playerId;
  const execute=(state,from,to)=>{
    const pending=proposeTrade(state,[{from,to,playerId},{from:to,to:from,playerId:state.reserves[to].playerId}]);
    return executeTrade(pending,pending.proposals.at(-1).id);
  };
  const next=execute(execute(book,a,b),b,c);
  assert.deepEqual([0,1,2].map(index=>ownersAt(next,index).get(playerId)),[a,b,c]);
  const owners=ownersAt(next,1);
  owners.clear();
  assert.equal(ownersAt(next,1).size,30);
  for (const count of [-1,3,"1",null,undefined,0.5]) assert.throws(()=>ownersAt(next,count),/number of trades/);
});

test("only the recipient of a Wild Card gains one new stadium choice on each transfer",()=>{
  const book=allStar(3);
  const [a,b,c]=book.teams.map(t=>t.league.teamId);
  const swap=(state,from,to,stadium)=>{
    const moves=[{from,to},{from:to,to:from}].map(m=>({...m,...(stadium ? {stadium:true} :
      {playerId:state.reserves[m.from].playerId})}));
    const proposed=proposeTrade(state,moves);
    return executeTrade(proposed,proposed.proposals.at(-1).id);
  };
  const playersOnly=swap(book,a,b,false);
  assert.throws(()=>setVenue(playersOnly,a,"wild",stadiums[3]),/Wild Card/);
  const first=setVenue(swap(playersOnly,a,b,true),b,"wild",stadiums[3]);
  assert.throws(()=>setVenue(swap(first,b,c,false),b,"wild",stadiums[4]),/Wild Card/);
  const second=setVenue(swap(first,b,c,true),c,"wild",stadiums[4]);
  assert.equal(stadiumFor(second,c),stadiums[4]);
  assert.throws(()=>setVenue(second,c,"wild",stadiums[5]),/Wild Card/);
});

test("restore rejects missing proposal players but preserves stale terms after a different trade",()=>{
  const book=allStar();
  const [a,b]=book.teams.map(t=>t.league.teamId);
  const moves=[{from:a,to:b,playerId:book.reserves[a].playerId},{from:b,to:a,playerId:book.reserves[b].playerId}];
  const pending=proposeTrade(proposeTrade(book,moves),moves);
  const [first,second]=pending.proposals;
  const moved=executeTrade(pending,second.id);
  const restored=validateBook(JSON.parse(JSON.stringify(moved)));
  assert.throws(()=>executeTrade(restored,first.id),/changed clubs/);
  for (const source of [restored,vetoTrade(restored,first.id)]) {
    const damaged=structuredClone(source);
    damaged.proposals[0].moves[0].playerId=crypto.randomUUID();
    assert.throws(()=>validateBook(damaged),/Unknown player/);
  }
});
