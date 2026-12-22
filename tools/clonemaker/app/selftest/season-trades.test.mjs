import test from "node:test";
import assert from "node:assert/strict";
import {enroll} from "../ui/league.mjs";
import {createSeason,saveClub,setReserve,lockSeason,setVenue,stadiums} from "../ui/league-book.mjs";
import {addSeries} from "../ui/season-series.mjs";
import {drawTrades} from "../ui/season-trades.mjs";

function fixture() {
  let book=createSeason("Season",{allStar:true});
  for (const code of ["AAA","BBB","CCC"]) {
    const t=enroll({player:code,rows:Array.from({length:10},(_,i)=>({
      pos:i%9,source:2,label:code+i,star:false,captain:!i
    }))},{abbreviation:code,displayName:code,uniformId:"road",primaryColor:"#223344",secondaryColor:"#ffaabb"});
    const reserve=t.rows.pop();
    book=setReserve(saveClub(book,t),t.league.teamId,reserve);
    book=setVenue(book,t.league.teamId,"fixed",stadiums[book.teams.length]);
  }
  const [a,b]=book.teams.map(t=>t.league.teamId);
  book=addSeries(lockSeason(book),a,b);
  book.games[0].lineup={confirmed:true};
  return book;
}

function view(book) {
  const tag=(type,text="",cls="")=>({
    type,text,cls,children:[],focus(){},setAttribute(){},
    append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];}
  });
  const group=(cls,...nodes)=>{const node=tag("div","",cls);node.append(...nodes);return node;};
  const page=group("");
  const api={};
  drawTrades({book,page,group,tag,button:(text,click)=>({...tag("button",text),click}),
    prompt:(title,fields,action,confirm)=>Object.assign(api,{title,fields,confirm}),
    field:(text,control)=>group(text,control),picker:(items,value)=>({...tag("select"),items,value}),
    table:()=>tag("table"),crest:()=>tag("span"),player:r=>r.label,
    option:t=>[t.league.teamId,t.league.displayName],commit:next=>{api.saved=next;}});
  const walk=n=>[n,...n.children.flatMap(walk)];
  api.click=(label,index=0)=>{
    const button=walk(page).filter(n=>n.type==="button" && n.text===label)[index];
    assert.ok(button && !button.disabled,label);
    button.click();
  };
  api.pick=(label,index,value)=>{
    const select=walk(page).filter(n=>n.cls===label)[index].children[0];
    assert.ok(select.items.some(([id])=>id===value),label);
    select.value=value;
    select.onchange();
  };
  return api;
}

test("review reserve exchange, warn about frozen lineups, save pending, then execute",()=>{
  const book=fixture(),ui=view(book);
  const [a,b]=book.teams.map(t=>t.league.teamId);
  ui.click("Add club");
  ui.click("Add another item",0);
  ui.click("Remove club",2);
  ui.click("×",1);
  ui.pick("Sends",0,book.reserves[a].playerId);
  ui.pick("Sends",1,book.reserves[b].playerId);
  ui.click("Review proposal");
  assert.ok(ui.fields.some(n=>n.cls==="st-alert"));
  assert.equal(ui.saved,undefined);
  ui.confirm();
  assert.equal(ui.saved.proposals[0].status,"pending");
  const execute=view(ui.saved);
  execute.click("Review and execute");
  execute.confirm();
  assert.equal(execute.saved.reserves[b].playerId,book.reserves[a].playerId);
  assert.deepEqual(execute.saved.games,book.games);
});

test("three-club venue agreement, veto and closure require confirmation",()=>{
  const book=fixture(),ui=view(book);
  ui.click("Add club");
  for (let i=0;i<3;i++) {
    ui.pick("Sends",i,"stadium");
    ui.pick("To",i,book.teams[(i+1)%3].league.teamId);
  }
  ui.click("Review proposal");
  ui.confirm();
  const veto=view(ui.saved);
  veto.click("Veto");
  assert.equal(veto.saved,undefined);
  veto.confirm();
  assert.equal(veto.saved.proposals[0].status,"vetoed");
  const close=view(veto.saved);
  close.click("Close trades");
  close.confirm();
  assert.equal(close.saved.tradesClosed,true);
  view(close.saved);
});
