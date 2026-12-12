(function(root){
  const E=root.TurnoEngine; const KEY='fakedb'; const db=JSON.parse(sessionStorage.getItem(KEY)||'{"companies":{},"members":{}}'); let me=JSON.parse(sessionStorage.getItem('fakeme')||'null'); window.__calls=[];
  const clone=o=>JSON.parse(JSON.stringify(o)); const keep=()=>{sessionStorage.setItem(KEY,JSON.stringify(db));sessionStorage.setItem('fakeme',JSON.stringify(me));};
  root.TurnoData={
    init(){}, onAuth(){},
    async user(){return me}, async signIn(email){me={email,id:'u-'+email};keep();}, async signUp(email){return {session:null}}, async signOut(){me=null;keep();},
    async resetPassword(){}, async updatePassword(){},
    async memberships(){const out=[];Object.entries(db.members).forEach(([cid,list])=>list.filter(m=>m.email===me.email&&m.active).forEach(m=>out.push({companyId:cid,role:m.role,name:db.companies[cid].name,status:'attiva',employeeId:m.employee_id||null})));return out},
    async createCompany(name,settings,tpls){const id='c'+Object.keys(db.companies).length; db.companies[id]={id,name,legalName:'',code:'X',timezone:'Europe/Rome',status:'attiva',settings,templates:tpls.map((t,i)=>({...t,id:'t'+i,enabled:true})),stores:[],employees:[],authorizations:[],plans:{},audit:[]}; db.members[id]=[{user_id:me.id,email:me.email,role:'amministratore',active:true}]; keep(); return id},
    async members(id){return db.members[id]}, async claimAccess(){let n=0;Object.values(db.companies).forEach(c=>c.employees.forEach(e=>{if(e.email&&e.accessRole&&e.active!==false&&e.email===me.email){const L=db.members[c.id];const m=L.find(x=>x.email===me.email);if(m){m.role=e.accessRole;m.employee_id=e.id;m.active=true}else L.push({user_id:me.id,email:me.email,role:e.accessRole,active:true,employee_id:e.id});n++}}));keep();return n},
    async canCreateCompany(){return !Object.keys(db.companies).length||Object.values(db.members).some(L=>L.some(m=>m.email===me.email&&m.role==='amministratore'))},
    async setMember(){return [{}]},
    async loadCompany(id){return clone(db.companies[id])},
    async leaves(cid){return clone((db.leaves||[]).filter(r=>r.cid===cid))},
    async requestLeave(cid,o){db.leaves=db.leaves||[];db.leaves.unshift({id:'l'+(db.leaves.length+1),cid,empId:o.empId||db.companies[cid].employees[0].id,from:o.from,to:o.to,kind:o.kind,note:o.note,status:'richiesta',createdAt:'ora'});keep();window.__calls.push('requestLeave');},
    async cancelLeave(id){const r=db.leaves.find(x=>x.id===id);r.status='annullata';keep();},
    async decideLeave(id,ok,note){const r=db.leaves.find(x=>x.id===id);r.status=ok?'approvata':'rifiutata';r.decisionNote=note;keep();window.__calls.push('decideLeave:'+ok);return {absence:ok?{id:'a1',from:r.from,to:r.to,kind:r.kind,note:r.note}:null,conflicts:2};},
    async pushKey(){return 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';},
    async savePush(sub){window.__calls.push('savePush:'+sub.endpoint);},
    async removePush(ep){window.__calls.push('removePush');},
    async pushTest(){window.__calls.push('pushTest');return {sent:1,devices:1};},
    async flushPush(){window.__calls.push('flushPush');},
    async deleteLeave(id){db.leaves=db.leaves.filter(x=>x.id!==id);keep();window.__calls.push('deleteLeave');return {removedAbsences:['a1']};},
    async _seedNotif(n){db.notifs=db.notifs||[];db.notifs.unshift(n);keep();},
    async notifications(cid){return (db.notifs||[]).filter(n=>n.cid===cid)},
    async markRead(ids){(db.notifs||[]).forEach(n=>{if(ids.includes(n.id))n.read=true});keep();window.__calls.push('markRead');},
    async clearTestCalendar(id){const x=db.companies[id]; if(!x.settings.isTest) throw new Error('Si può fare solo in un\'azienda di prova'); x.plans={}; x.authorizations=[];},
    async clearCalendar(id){const x=db.companies[id]; x.plans={}; x.authorizations=[];},
    async discardDrafts(id){const x=db.companies[id]; Object.entries(x.plans).forEach(([w,p])=>{if(p.status!=='bozza')return; if(!(p.versions||[]).some(v=>v.state==='pubblicato')){delete x.plans[w];return;} p.shifts=Object.values(p.pubShiftsByKey||{}).flat(); p.status='pubblicato';});},
    async deleteTestCompany(id){if(!db.companies[id].settings.isTest) throw new Error('Si può fare solo in un\'azienda di prova'); delete db.companies[id]; delete db.members[id];},
    async loadRoster(id){const c=clone(db.companies[id]);const m=db.members[id].find(x=>x.email===me.email);const plans={};Object.entries(c.plans).forEach(([w,p])=>{if(p.status==='pubblicato')plans[w]={status:'pubblicato',version:p.version,shifts:p.shifts,versions:[]}});
      return {...c,readOnly:true,me:m&&m.employee_id||null,plans,audit:[],authorizations:[],employees:c.employees.map(e=>({id:e.id,firstName:e.firstName,lastName:e.lastName,active:e.active,baseStoreId:e.baseStoreId,profile:{},availability:{},weeks:{},limits:{}}))}},
    async save(c){window.__calls.push('save'); const x=clone(c); x.audit.forEach(a=>delete a._new); c.audit.forEach(a=>delete a._new); db.companies[c.id]=x; const L=db.members[c.id]; x.employees.forEach(e=>{const lk=L.find(m=>m.employee_id===e.id); if(lk&&(lk.email!==e.email||!e.accessRole)){L.splice(L.indexOf(lk),1)} }); keep();},
    async publish(c,plans,sc){sc=sc||{};await this.save(c); const x=db.companies[c.id]; const weeks=Object.keys(x.plans).filter(w=>x.plans[w].status==='bozza'&&[].concat(plans).some(p=>p.version===x.plans[w].version&&p.shifts.length===x.plans[w].shifts.length)); for(const week of weeks){const f=sc.from&&sc.from>week?sc.from:week,t=E.addDays(week,6);const to=sc.to&&sc.to<t?sc.to:t; const v=E.validate(E.resolveInput(x,week),x.plans[week].shifts,{storeIds:sc.storeIds,from:f,to}).filter(i=>i.level==='bloccante'); if(v.length){const e=new Error('Conflitti rigidi non risolti'); e.issues=v; throw e;}} for(const week of weeks){const f=sc.from&&sc.from>week?sc.from:week,t=E.addDays(week,6);const to=sc.to&&sc.to<t?sc.to:t;const whole=f===week&&to===t; Object.assign(x.plans[week],{status:'pubblicato',pubStores:sc.storeIds||null,pubFrom:whole?null:f,pubTo:whole?null:to}); x.plans[week].versions=[{n:x.plans[week].version,state:'pubblicato',at:'ora',by:me.email,shifts:x.plans[week].shifts.length}];} keep(); return {ok:true}}
  };
})(window);
