import test from "node:test";
import assert from "node:assert/strict";
import {enroll} from "../ui/league.mjs";
import {createSeason,saveClub,setVenue,setReserve,rotateReserve,lockSeason,stadiums,club} from "../ui/league-book.mjs";
import {scheduleSeason,addSeries,checkSeriesGame,seriesStandings,reviewPitching} from "../ui/season-series.mjs";

function league(n=2,shared=false) {
  let book=createSeason("Synthetic",{allStar:true});
  for (let i=0;i<n;i++) {
    const code="T"+i;
    const team=enroll({player:code,rows:Array.from({length:10},(_,pos)=>({
      source:pos,pos:pos%9,captain:pos===0,star:false}))},
    {displayName:code,abbreviation:code,uniformId:"road",primaryColor:"#223344",secondaryColor:"#ffaabb"});
    const reserve=team.rows.pop(), id=team.league.teamId;
    book=setReserve(saveClub(book,team),id,reserve);
    book=setVenue(book,id,"fixed",stadiums[shared?0:i%6]);
  }
  return lockSeason(book);
}

function series(length=0,shared=false) {
  const book=league(2,shared);
  const [a,b]=book.teams.map(t=>t.league.teamId);
  const options=length ? {playoff:true,games:Array(length).fill({away:b,home:a,host:a,venueTeam:b})} : {};
  return addSeries(book,a,b,options);
}

function lineup(book,i) {
  const g=book.games[i];
  const side=teamId=>({teamId,players:club(book,teamId).rows.map(r=>({
    playerId:r.playerId,sourceCharId:r.source,fieldingHand:"Right",battingHand:"Left",
    fieldingPosition:(r.pos+9-i)%9,captain:r.captain,superstar:false
  }))});
  return {stadium:book.venues[g.venueTeam].stadium,away:side(g.away),home:side(g.home)};
}

function play(book,i,away,home) {
  const g=book.games[i];
  g.lineup=lineup(book,i);
  const lines=["away","home"].flatMap(side=>g.lineup[side].players.map(p=>({
    id:p.playerId,teamId:g[side],name:"Player",number:"",ab:0,hits:0,hr:0,rbi:0,walks:0,outs:0,strikeouts:0
  })));
  g.result={gameId:String(i+1),stock:true,away,home,lines};
}

function check(book,i,l=lineup(book,i)) {
  return checkSeriesGame(book,book.games[i].id,l);
}

test("14-club schedule has 91 unique series, two per week plus one floating per club",()=>{
  const book=scheduleSeason(league(14));
  assert.equal(book.games.length,273);
  assert.equal(new Set(book.games.map(g=>g.seriesId)).size,91);
  const first=book.games.filter(g=>g.gameNumber===1);
  assert.equal(new Set(first.map(g=>[g.away,g.home].sort().join())).size,91);
  for (const {league:{teamId}} of book.teams) {
    const series=first.filter(g=>[g.away,g.home].includes(teamId));
    for (const week of [1,2,3,4,5,6,"Floating"])
      assert.equal(series.filter(g=>g.week===week).length,week==="Floating"?1:2);
  }
  const [one,two,three]=book.games;
  assert.equal(one.home,one.host);
  assert.equal(two.home,one.away);
  assert.equal(three.host,one.home);
  assert.equal(three.away,three.venueTeam);
  assert.throws(()=>scheduleSeason(book),/already/);
  assert.throws(()=>series(4),/playoff/);
});

test("regular stars, batting-hand independent starter keys, rotation deadline and shared venue",()=>{
  let book=series(0,true);
  assert.deepEqual(check(book,0).errors,[]);
  assert.match(check(book,1).errors.join(),/earlier/);
  play(book,0,0,1);
  const second=lineup(book,1);
  assert.match(check(book,1,second).errors.join(),/exactly 1/);
  second.home.players[4].superstar=true;
  assert.deepEqual(check(book,1,second).errors,[]);
  const duplicate=structuredClone(second);
  duplicate.away.players[0].fieldingPosition=0;
  duplicate.away.players[1].fieldingPosition=8;
  duplicate.away.players[0].battingHand="Right";
  assert.match(check(book,1,duplicate).errors.join(),/starter/);
  duplicate.away.players[0].fieldingHand="Left";
  assert.match(check(book,1,duplicate).errors.join(),/starter/);
  play(book,1,3,0);
  book.games[1].lineup=second;
  assert.match(check(book,2).errors.join(),/ten players/);
  for (const t of book.teams) book=rotateReserve(book,t.league.teamId,8);
  const third=lineup(book,2);
  third.home.players[3].superstar=third.home.players[4].superstar=true;
  assert.match(check(book,2,third).errors.join(),/repeat/);
  third.home.players[4].superstar=false;
  third.home.players[5].superstar=true;
  assert.match(check(book,2,third).errors.join(),/Agree/);
  third.agreed=true;
  assert.deepEqual(check(book,2,third).errors,[]);
  assert.match(check(book,2,third).warnings.join(),/relief history/);
});

test("playoffs require all ten by game two, games-down stars and two games of pitcher rest",()=>{
  let book=series(5);
  play(book,0,0,1);
  assert.match(check(book,1).errors.join(),/ten players/);
  for (const t of book.teams) book=rotateReserve(book,t.league.teamId,8);
  play(book,1,2,0);
  const second=book.games[1].lineup;
  second.away.players[3].superstar=true;
  assert.deepEqual(check(book,2).errors,[]);
  const id=book.games[2].home;
  const rows=club(book,id).rows;
  for (let i=0;i<2;i++) book.games[i].pitching={[id]:[
    {playerId:rows[i].playerId,outs:9,tired:false},{playerId:rows[2].playerId}
  ]};
  assert.match(check(book,2).errors.join(),/rest/);
  const order=book.games[0].pitching[id];
  order[0].outs=8;
  order.push(order[0]);
  assert.match(check(book,2).errors.join(),/three innings/);
  assert.match(check(book,2).errors.join(),/re-entry/);
});

test("standings retain raw scores, cap each margin, skip rehearsals and playoffs, leave ties unresolved",()=>{
  const book=series();
  play(book,0,20,0);
  play(book,1,12,0);
  play(book,2,1,0);
  book.games[2].result.rehearsal=true;
  const rows=seriesStandings(book);
  assert.deepEqual(rows.map(r=>[r.wins,r.rank,r.tied,r.differential]),[[1,1,true,0],[1,1,true,0]]);
  assert.equal(rows.reduce((n,r)=>n+r.scored,0),32);
  const playoffs=series(7);
  play(playoffs,0,2,0);
  assert.equal(seriesStandings(playoffs)[0].wins,0);
});

test("a complete head-to-head series breaks a wins tie before run differential",()=>{
  let book=league(4);
  const [a,b,c,d]=book.teams.map(t=>t.league.teamId);
  for (const pair of [[a,b],[b,c],[a,d]]) book=addSeries(book,...pair);
  for (const [i,[away,home]] of [[0,1],[1,0],[0,20],[0,10],[10,0],[10,0],[0,1],[1,0],[0,10]].entries())
    play(book,i,away,home);
  const rows=seriesStandings(book);
  assert.deepEqual(rows.slice(0,2).map(r=>[r.team.teamId,r.wins,r.headToHead]),[[a,4,2],[b,4,1]]);
  assert.ok(rows[0].differential<rows[1].differential);
});

test("reject a series with missing games or malformed flags on restore",()=>{
  const book=series(7);
  book.games[0].playoff="true";
  assert.throws(()=>rotateReserve(book,book.games[0].away,1),/schedule/);
  book.games[0].playoff=true;
  book.games.pop();
  assert.throws(()=>rotateReserve(book,book.games[0].away,1),/together/);
});

test("restore checks both stadiums, home/host rotation, series identity, week and unique launch IDs",()=>{
  const original=series();
  const [first,second]=original.games;
  first.lineup={startGameId:"abc"};
  second.lineup={startGameId:"def"};
  for (const change of [
    b=>delete b.venues[first.home], b=>delete b.venues[first.away],
    b=>b.games[0].host=first.away, b=>b.games[2].venueTeam=first.away,
    b=>Object.assign(b.games[1],{away:first.away,home:first.home}),
    b=>{b.games[0].gameNumber=3;b.games[2].gameNumber=1;},
    b=>b.games.forEach(g=>delete g.seriesId), b=>b.games[2].seriesLength=5,
    b=>b.games[2].week=2, b=>b.games.forEach(g=>g.week=7),
    b=>b.games[1].lineup.startGameId="abc"
  ]) {
    const bad=structuredClone(original);
    change(bad);
    assert.throws(()=>rotateReserve(bad,first.home,8),/series|stadium|starting game ID/);
  }
  original.games.reverse();
  rotateReserve(original,first.home,8);
});

test("pitcher review checks duplicate throwing hands, relievers, superstar and rest in all series lengths",()=>{
  for (const length of [0,3,5,7]) {
    const book=series(length);
    for (let i=0;i<3;i++) play(book,i,1,0);
    const [a,b,c]=book.games, id=a.home;
    const side=g=>g.home===id ? g.lineup.home.players : g.lineup.away.players;
    const review=g=>reviewPitching(g,id,book.games).errors.join();
    const relief=(g,i)=>g.result.lines.find(l=>l.id===side(g)[i].playerId);
    for (const game of book.games.slice(0,3)) {
      for (const p of side(game).slice(0,3)) p.sourceCharId=2;
    }
    assert.match(review(b),/starter/);
    side(b)[1].fieldingHand="Left";
    assert.equal(review(b),"");
    assert.match(review(c),/one left-handed/);
    side(c)[2].sourceCharId=3;
    relief(a,4).pitches=2;
    relief(b,4).pitches=4;
    relief(c,4).pitches=1;
    assert.match(review(c),/rest/);
    side(c)[4].fieldingHand="Left";
    assert.match(review(c),/rest/);
    side(c)[4].superstar=true;
    assert.match(review(c),/superstar/);
    c.pitching={[id]:[null]};
    assert.match(review(c),/pitching order/);
    assert.ok(reviewPitching(c,id).warnings.some(w=>w.includes("earlier")));
  }
});

test("three identical throwing hands cannot use different relievers as independent pitchers",()=>{
  const book=series(7);
  for (let i=0;i<2;i++) play(book,i,1,0);
  const [a,b]=book.games, id=a.home;
  for (const g of [a,b]) {
    const players=g.lineup.home.players;
    for (const p of players.slice(4,7)) p.sourceCharId=14;
    g.result.lines.find(l=>l.id===players[g===a?4:5].playerId).pitches=2;
  }
  assert.match(reviewPitching(b,id,[a]).errors.join(),/one left-handed/);
  b.lineup.home.players[5].fieldingHand="Left";
  assert.deepEqual(reviewPitching(b,id,[a]).errors,[]);
});
