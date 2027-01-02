import test from "node:test";
import assert from "node:assert/strict";
import {executeTrade,proposeTrade,schedule,createSeason,saveClub} from "../ui/league-book.mjs";
import {addSeries} from "../ui/season-series.mjs";
import {changePlayer} from "../ui/season-match.mjs";
import {copyWarnings,gameRoster,quickSteps} from "../ui/season-quick.mjs";
import {clean,gameFacts,gameLabel,gameRosters,matchupDifferences,matchupGame,openGames,readClubRoster,readLeague,rioDifferences,
  seriesScore,starNotes,stadiumOf,websiteLineup} from "../ui/next-game.mjs";
import {fixture} from "./proof-fixture.mjs";
import {clubs,joined} from "./joined-fixture.mjs";

const ids=book=>book.teams.map(t=>t.league.teamId);
const facts=(view,g)=>Object.fromEntries(gameFacts(view,g));
const labels=view=>openGames(view).open.map(g=>gameLabel(g)+" "+(view.clubs.get(g.away)?.code ?? "?")+"@"+(view.clubs.get(g.home)?.code ?? "?"));
function league() {
  let book=clubs();
  const [iro,ccc,smh,jun]=ids(book);
  // Not in the order of the weeks, as an organizer may add them.
  book=addSeries(book,iro,jun,{week:"Floating"});
  book=addSeries(book,smh,iro,{week:2});
  book=addSeries(book,iro,ccc,{week:1});
  return book;
}

test("the next game follows the weeks, a begun series comes first",()=>{
  const book=league(),[iro]=ids(book);
  const view=readLeague(joined(book,iro));
  assert.deepEqual(labels(view),[1,2].flatMap(w=>[1,2,3].map(n=>"Week "+w+" · Game "+n+" of 3")).concat([1,2,3].map(n=>"Any week · Game "+n+" of 3"))
    .map((l,i)=>l+" "+["CCC@IRO","IRO@CCC","IRO@CCC","IRO@SMH","SMH@IRO","SMH@IRO","JUN@IRO","IRO@JUN","IRO@JUN"][i]));
  const begun=readLeague(joined(book,iro,{scores:{0:[2,5],6:[1,0]}}));
  assert.deepEqual(labels(begun).slice(0,4),["Week 1 · Game 2 of 3 IRO@CCC","Week 1 · Game 3 of 3 IRO@CCC",
    "Any week · Game 2 of 3 IRO@JUN","Any week · Game 3 of 3 IRO@JUN"]);
});

test("opponent, sides, lobby, records and the series so far",()=>{
  const book=league(),[iro]=ids(book);
  // Week 1, game 1: Comets 4, Owls 2.
  const view=readLeague(joined(book,iro,{scores:{6:[4,2]}}));
  const [g]=openGames(view).open,f=facts(view,g);
  assert.equal(gameLabel(g),"Week 1 · Game 2 of 3");
  assert.match(f["Home and away"],/away club/);
  assert.equal(f["Who opens the lobby"],"Copper Canyon Comets host");
  assert.equal(f.Stadium,"DK's Jungle, the park of Copper Canyon Comets");
  assert.match(f["Season so far"],/You: 0–1, .*place.* · Copper Canyon Comets: 1–0, place 1/);
  assert.equal(f["This series"],"Copper Canyon Comets lead 1–0 (Game 1: CCC 4, IRO 2)");
  const other=readLeague(joined(book,ids(book)[1],{scores:{6:[4,2]}}));
  assert.equal(facts(other,openGames(other).open[0])["This series"],"You lead 1–0 (Game 1: CCC 4, IRO 2)");
  assert.equal(facts(other,openGames(other).open[0])["Who opens the lobby"],"You host");
  // Game 3 was chosen first.
  assert.deepEqual(seriesScore(view,openGames(view).open[1]).earlier.map(x=>x.series.game),[2]);
});

test("no schedule, no games for the club, everything played",()=>{
  const empty=clubs(),[iro,ccc,smh,jun]=ids(empty);
  assert.equal(openGames(readLeague(joined(empty,iro))).status,"no-schedule");
  const book=addSeries(empty,smh,jun,{week:1});
  assert.equal(openGames(readLeague(joined(book,iro))).status,"none-for-club");
  const done=addSeries(empty,iro,ccc,{week:1});
  assert.equal(openGames(readLeague(joined(done,iro,{scores:{0:[1,2],1:[1,2],2:[1,2]}}))).status,"finished");
});

test("playoffs come last, and a decided series needs no more games",()=>{
  let book=clubs();
  const [iro,ccc]=ids(book);
  const at=home=>({home,away:home===iro ? ccc : iro,host:home,venueTeam:home});
  book=addSeries(book,iro,ccc,{playoff:true,games:[iro,ccc,iro,ccc,iro].map(at)});
  book=addSeries(book,iro,ccc,{week:3});
  const view=scores=>readLeague(joined(book,iro,{scores}));
  assert.equal(gameLabel(openGames(view({})).open[0]),"Week 3 · Game 1 of 3");
  const regular={5:[0,1],6:[0,1],7:[1,0]};
  // The Owls win at home, lose on the road and win again: 2–1 does not decide a best of five.
  const two={...regular,0:[1,3],1:[1,3],2:[1,3]};
  assert.deepEqual(labels(view(two)),["Playoffs · Game 4 of 5 IRO@CCC","Playoffs · Game 5 of 5 CCC@IRO"]);
  const over=view({...two,3:[6,2]});
  assert.deepEqual(openGames(over),{open:[],status:"finished"});
});

test("an opponent that is not decided yet waits at the end",()=>{
  const book=league(),[iro]=ids(book);
  const data=joined(book,iro);
  const first=data.season.games.find(g=>g.week===1);
  first[first.home===iro ? "away" : "home"]=null;
  const view=readLeague(data),{open}=openGames(view);
  assert.equal(open.at(-1).id,first.id);
  assert.notEqual(open[0].id,first.id);
  assert.match(facts(view,open.at(-1))["Season so far"],/^You: no games yet$|^You: 0–0$/);
  assert.deepEqual(websiteLineup(view,data.rosters,open.at(-1)),{problems:[]});
});

test("the stadium: fixed, a free choice, the same park twice, and not chosen",()=>{
  const book=league(),[iro,,,jun]=ids(book);
  const view=readLeague(joined(book,iro));
  const find=(v,week,game)=>v.games.find(g=>g.series.week===week && g.series.game===game);
  assert.deepEqual(stadiumOf(view,find(view,1,1)),{name:"Mario Stadium",text:"Mario Stadium, your park"});
  assert.match(stadiumOf(view,find(view,"Floating",2)).text,/^Juniper Foxes pick it/);
  const foxes=readLeague(joined(book,jun));
  assert.match(stadiumOf(foxes,find(foxes,"Floating",2)).text,/^You pick it/);
  // Owls and Herons share a park: only game three is open.
  assert.match(stadiumOf(view,find(view,2,3)).text,/Agree on a stadium/);
  assert.equal(stadiumOf(view,find(view,2,2)).name,"Mario Stadium");
  const none=readLeague(joined(book,iro,{change:s=>{s.clubs[0].stadium=null;}}));
  assert.match(stadiumOf(none,find(none,1,1)).text,/Ask the organizer/);
});

test("a league without series has no host and no park owner",()=>{
  let book=createSeason("Simple");
  for (const t of clubs().teams.slice(0,2)) book=saveClub(book,t);
  const [a,b]=ids(book);
  book=schedule(book,a,b,"Opening night");
  const view=readLeague(joined(book,b)),[g]=openGames(view).open;
  assert.equal(gameLabel(g),"Opening night");
  const f=facts(view,g);
  assert.match(f["Who opens the lobby"],/Agree/);
  assert.match(f.Stadium,/Agree/);
  assert.ok(!("This series" in f));
  assert.deepEqual(starNotes(view,g,websiteLineup(view,joined(book,b).rosters,g).lineup),[]);
});

test("the website's lineups are the ones of today, also after a trade",()=>{
  let book=league();
  const [iro,ccc]=ids(book);
  const lineups=b=>{
    const data=joined(b,iro),view=readLeague(data);
    return websiteLineup(view,data.rosters,openGames(view).open[0]).lineup;
  };
  const before=lineups(book);
  assert.deepEqual([before.away.displayName,before.home.displayName,before.stadium],["Copper Canyon Comets","Ironwood Owls","Mario Stadium"]);
  assert.equal(before.confirmed,false);
  // #1 Biscuit is the captain, #2 Timber is not, so these two DKs can be told apart.
  assert.deepEqual(copyWarnings(before),[]);
  const [out,back]=[book.teams[0].rows[3],book.teams[1].rows[1]];
  book=proposeTrade(book,[{from:iro,to:ccc,playerId:out.playerId},{from:ccc,to:iro,playerId:back.playerId}]);
  book=executeTrade(book,book.proposals[0].id);
  const after=lineups(book);
  assert.equal(after.home.players[3].playerId,back.playerId);
  assert.equal(after.home.players[3].fieldingPosition,before.home.players[3].fieldingPosition);
  assert.equal(after.away.players[1].playerId,out.playerId);
  // Now each club has two copies that bat and throw alike.
  assert.deepEqual(copyWarnings(after),["Copper Canyon Comets: #4 Pocket and #4 Pocket are both Diddy with the same hands.",
    "Ironwood Owls: #2 Timber and #2 Timber are both DK with the same hands."]);
  const roster=JSON.parse(JSON.stringify(gameRoster(after,"home")));
  assert.equal(roster.Players[3]["Player ID"],back.playerId);
  assert.ok(!("Logo" in roster));
});

test("the steps do not invent what only the organizer knows",()=>{
  const book=league(),data=joined(book,ids(book)[0]),view=readLeague(data);
  const {lineup}=websiteLineup(view,data.rosters,openGames(view).open[0]);
  const text=quickSteps(lineup,{putsRosters:true}).flat(2).join("\n");
  assert.ok(!/undefined|null|NaN/.test(text),text);
  for (const part of ["Put rosters in Rio","ID 71","the player of Ironwood Owls","Star skills and Mercy: ask the organizer","Open the matchup file"])
    assert.ok(text.includes(part),part);
  const confirmed=quickSteps(fixture({rosters:true}).matchup.lineup,{putsRosters:true}).flat(2).join("\n");
  assert.ok(confirmed.includes("Put rosters in Rio") && confirmed.includes("Summit gets port 1") && !confirmed.includes("Save button"));
});

test("Superstars on the website that do not fit the series are named",()=>{
  let book=league();
  const [iro,ccc]=ids(book);
  const notes=(b,scores)=>{
    const data=joined(b,iro,{scores}),view=readLeague(data),[g]=openGames(view).open;
    return starNotes(view,g,websiteLineup(view,data.rosters,g).lineup);
  };
  assert.deepEqual(notes(book,{}),[]);
  assert.deepEqual(notes(book,{6:[4,2]}),["Ironwood Owls: 1 in this game, 0 on the website."]);
  book=changePlayer(book,iro,4,{star:true});
  assert.deepEqual(notes(book,{6:[4,2]}),[]);
  book=changePlayer(book,ccc,4,{star:true});
  assert.deepEqual(notes(book,{6:[4,2]}),["Copper Canyon Comets: 0 in this game, 1 on the website."]);
});

test("a matchup file counts more than the website",()=>{
  const {book,matchup}=fixture({rosters:true}),{lineup}=matchup;
  const pines=lineup.away.teamId;
  const show=(b,more)=>{
    const data=joined(b,pines,more),view=readLeague(data),g=matchupGame(view,lineup);
    return matchupDifferences(view,g,websiteLineup(view,data.rosters,g).lineup,lineup);
  };
  assert.deepEqual(show(book),[]);
  // The club moved a batter and changed a position after the organizer confirmed the game.
  const moved=changePlayer(changePlayer(book,pines,0,{order:1}),lineup.home.teamId,0,{position:3});
  const rows=show(moved);
  assert.deepEqual(rows.map(([where])=>where),["PIN batter 1","PIN batter 2","HBR batter 1","HBR batter 4"]);
  assert.match(rows[1][1],/^#7 Aspen · DK/);
  assert.match(rows[0][2],/^#7 Aspen · DK/);
  const park=show(book,{change:s=>{for (const c of s.clubs) c.stadium={kind:"fixed",name:"Yoshi Park"};}});
  assert.deepEqual(park,[["Stadium","Yoshi's Park","DK's Jungle"]]);
});

test("a matchup file that is not for this player's next game says why",()=>{
  const {book,matchup:{lineup}}=fixture({rosters:true});
  const view=more=>readLeague(joined(book,lineup.away.teamId,more));
  assert.equal(matchupGame(view(),lineup).id,lineup.gameId);
  assert.throws(()=>matchupGame(view(),{...lineup,bookId:lineup.gameId}),/another league/);
  assert.throws(()=>matchupGame(view(),{...lineup,gameId:lineup.bookId}),/not on the league website yet/);
  assert.throws(()=>matchupGame(view({scores:{0:[1,2]}}),lineup),/already on the website with a result/);
  const other={...lineup,away:{...lineup.away,teamId:lineup.bookId}};
  assert.throws(()=>matchupGame(view(),other),/two other clubs/);
});

test("what the player changed in Rio is shown spot by spot",()=>{
  const {lineup}=fixture({rosters:true}).matchup;
  const inRio=JSON.parse(JSON.stringify(gameRoster(lineup,"home")));
  assert.deepEqual(rioDifferences(inRio,lineup.home),[]);
  inRio.Name="My Lights‮";
  inRio.Logo=5;
  inRio.Players[0].Superstar=1;
  inRio.Players[8]={};
  const rows=rioDifferences(inRio,lineup.home);
  assert.deepEqual(rows.map(([where])=>where),["Name","Logo","Batter 1","Batter 9"]);
  assert.equal(rows[0][1],"My Lights");
  assert.match(rows[2][1],/ · Superstar$/);
  assert.equal(rows[3][1],"—");
  // Nothing in the file is trusted.
  for (const odd of [null,{},{Name:7,Logo:"x",Players:[null,7,{CharID:"2"},{CharID:999,"Batting Hand":{}}]}])
    assert.ok(rioDifferences(odd,lineup.home).length>=9);
});

test("hostile text from a website stays one short line",()=>{
  assert.equal(clean(" Iron\u0000wood\r\n\tOwls‮⁦ "),"Iron wood Owls");
  assert.equal(clean("x".repeat(5000)).length,64);
  assert.equal(clean("\u{1F989}".repeat(40)),"\u{1F989}".repeat(32));
  assert.equal(clean("a\ud800b"),"ab");
  for (const bad of ["",7,null,undefined,{},"​‎"]) assert.equal(clean(bad,"Club"),"Club");
  const book=league(),[iro,ccc]=ids(book);
  const data=joined(book,iro);
  const evil="../../<img src=x onerror=alert(1)>\u0007‮"+"y".repeat(500);
  for (const c of data.season.clubs) c.name=evil;
  data.season.games[0].round=evil;
  const view=readLeague(data);
  for (const g of openGames(view).open) for (const [,text] of gameFacts(view,g)) assert.ok(!/[\p{Cc}\p{Cf}]/u.test(text));
  // Two clubs with one name would be one line in Rio's list.
  const {lineup}=websiteLineup(view,data.rosters,openGames(view).open[0]);
  assert.match(lineup.home.displayName,/ \(IRO\)$/);
  assert.match(lineup.away.displayName,/ \(CCC\)$/);
  assert.ok(lineup.home.displayName.length<=64);
});

test("wrong values from a website are left out or named, never used",()=>{
  const book=league(),[iro,ccc]=ids(book);
  for (const broken of [null,{},{clubId:iro},{clubId:iro,season:{season:{id:"x"}}}]) assert.throws(()=>readLeague(broken),/cannot read/);
  assert.throws(()=>readLeague(joined(book,book.id)),/not in this league any more/);
  const data=joined(book,iro);
  const g=data.season.games;
  g[0].id="../x"; g[1].week={}; g[2].result={away:-1,home:"3"}; g.push(null,7,{id:g[3].id});
  data.season.standings.rows.push(null,{club:iro,wins:"9",losses:0,ties:0});
  data.season.rio={version:"<b>",tag_set_id:"71; drop"};
  const view=readLeague(data);
  assert.equal(view.games.length,8);
  assert.equal(view.games[0].series,null);
  assert.equal(view.games[1].result,null);
  assert.equal(view.records.get(iro).wins,0);
  assert.deepEqual([view.version,view.tagSetId],[null,undefined]);

  const file=()=>structuredClone(data.rosters[ccc]);
  assert.equal(readClubRoster(file(),ccc).players.length,9);
  assert.deepEqual(readClubRoster(undefined,ccc),{problem:"missing"});
  const odd=[f=>{f.ID=iro.replaceAll("-","");},f=>{f.Players.pop();},f=>{f.Players[0].CharID=54;},f=>{f.Players[0]["Player ID"]="../../x";},
    f=>{f.Players[0]["Player ID"]=f.Players[1]["Player ID"];},f=>{f.Players[0]["Jersey Number"]="1/2";},f=>{f["Roster Format"]=2;},f=>{f.Players[0].Captain=true;}];
  for (const change of odd) {
    const f=file();
    change(f);
    assert.deepEqual(readClubRoster(f,ccc),{problem:"unreadable"},change.toString());
  }
  for (const change of [f=>{f.Players[0]={};},f=>{f.Players.forEach(p=>{p.Captain=0;});},f=>{f.Players[0]["Fielding Position"]=f.Players[1]["Fielding Position"];}]) {
    const f=file();
    change(f);
    assert.deepEqual(readClubRoster(f,ccc),{problem:"incomplete"},change.toString());
  }
});

test("the setup check gets the rosters of the game on the screen",()=>{
  const book=league(),[iro,ccc]=ids(book);
  const data=joined(book,iro),{opponent,files}=gameRosters(data);
  assert.equal(opponent,ccc);
  // The next game is at home, and the own club still comes first.
  assert.deepEqual(files.map(f=>f.ID),[iro,ccc].map(id=>id.replaceAll("-","")));
  // Nothing in it differs from the website, except the bench, which no game needs.
  const {Bench,...own}=data.rosters[iro];
  assert.deepEqual(JSON.parse(JSON.stringify(files[0])),own);
  const alone={opponent:null,files:[data.rosters[iro]]};
  delete data.rosters[ccc];
  assert.deepEqual(gameRosters(data),alone);
  const empty=clubs(),me=ids(empty)[0],quiet=joined(empty,me);
  assert.deepEqual(gameRosters(quiet),{opponent:null,files:[quiet.rosters[me]]});
  for (const broken of [null,{},{clubId:iro}]) assert.deepEqual(gameRosters(broken),{opponent:null,files:[null]});
});
