'use strict';
// Zero-account test backend. Only the host writes the IndexedDB room; guests
// receive a filtered state over WebRTC. No answers are sent to the signal server.
window.testRoom = async function (room) {
  const db = await new Promise((resolve,reject)=>{
    const req=indexedDB.open('one-truth-host-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('rooms'); req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
  function transact(key,write,fn) {
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('rooms',write?'readwrite':'readonly'), store=tx.objectStore('rooms'), get=store.get(key); let value;
      get.onsuccess=()=>{try {const r=get.result; const result=fn(r); value=result.value; if(result.save) store.put(result.save,key);}catch(e){reject(e);tx.abort();}};
      tx.oncomplete=()=>resolve(value); tx.onabort=()=>reject(tx.error||Error('Database update cancelled.'));
    });
  }
  if (!room) return async op=>{
    if(op!=='create') throw Error('Create a room first.'); const id=crypto.randomUUID();
    await transact(id,true,()=>({save:{phase:'submit',players:[],votes:[]}})); return {id};
  };
  if (!/^[0-9a-f-]{36}$/i.test(room)) throw Error('Invalid invitation.');
  const local=await transact(room,false,r=>({value:!!r}));
  const host=local && !new URL(location.href).searchParams.has('guest');
  const tokenKey='one-truth-seat:'+room; let token=sessionStorage.getItem(tokenKey);
  if(!token){token=crypto.randomUUID(); sessionStorage.setItem(tokenKey,token);}
  function apply(who,op,d,isHost=false){return transact(room,op!=='state',r=>{
    const ps=r.players, vs=r.votes, me=ps.find(p=>p.who===who), phase=r.phase;
    if(op==='state') return {value:{host:isHost,phase,me:me?.id??null,players:(!me&&!isHost)?[]:ps.map(p=>{
      const out={id:p.id,name:p.name}; if(phase==='submit')return out;
      const votes=vs.filter(v=>v.target===p.id); Object.assign(out,{A:p.A,B:p.B,total:votes.length,myPick:votes.find(v=>v.from===me?.id)?.pick});
      if(phase==='reveal')Object.assign(out,{lie:p.lie,votes:votes.map(v=>({name:ps.find(s=>s.id===v.from).name,pick:v.pick}))}); return out;
    })}};
    if(op==='submit'){
      if(me||phase!=='submit')throw Error('Already submitted or submissions closed.');
      const name=String(d.name||'').trim(),truth=String(d.truth||'').trim(),lie=String(d.lie||'').trim();
      if(!name||name.length>40||!truth||!lie||truth.length>240||lie.length>240||truth.toLowerCase()===lie.toLowerCase())throw Error('Enter your name and two different statements.');
      if(ps.length>=80)throw Error('Test room is full.'); if(ps.some(p=>p.name.toLowerCase()===name.toLowerCase()))throw Error('Choose a different display name.');
      const swap=Math.random()<.5; ps.push({id:ps.length+1,who,name,A:swap?lie:truth,B:swap?truth:lie,lie:swap?'A':'B'});
    }else if(op==='pick'){
      if(phase!=='vote'||!me||me.id===d.target||!ps.some(p=>p.id===d.target)||!['A','B'].includes(d.pick))throw Error('Vote not allowed.');
      const v=vs.find(v=>v.from===me.id&&v.target===d.target); if(v)v.pick=d.pick; else vs.push({from:me.id,target:d.target,pick:d.pick});
    }else if(isHost&&op==='vote'&&phase==='submit'&&ps.length>=2) r.phase='vote';
    else if(isHost&&op==='reveal'&&phase==='vote')r.phase='reveal'; else throw Error('Action not allowed.');
    return {save:r,value:{}};
  });}
  if(local&&!host)return (op,d)=>apply(token,op,d,false);
  const address='one-truth-'+room; const peer=host?new Peer(address):new Peer();
  peer.on('disconnected',()=>{if(!peer.destroyed) setTimeout(()=>{if(peer.disconnected)peer.reconnect();},2000);});
  if(host)peer.on('connection',conn=>conn.on('data',async msg=>{
    if(!msg||typeof msg.token!=='string'||!/^[a-f0-9-]{36}$/i.test(msg.token))return;
    let response; try{response={value:await apply(msg.token,msg.op,msg.data||{})};}catch(e){response={error:e.message};}
    if(conn.open)conn.send({id:msg.id,...response});
  }));
  if(host){peer.on('error',e=>{document.getElementById('mode').textContent='Remote connection unavailable: '+e.message+'. You can still test with a guest tab.';});return (op,d)=>apply('host',op,d,true);}
  await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('Cannot reach the room connection service. Try a different network and reload.')),12000);peer.once('open',()=>{clearTimeout(timer);ok();});peer.once('error',e=>{clearTimeout(timer);no(e);});});
  let conn, connecting; const pending=new Map();
  async function connect(){if(conn?.open)return conn; if(connecting)return connecting;
    connecting=new Promise((ok,no)=>{const c=peer.connect(address,{reliable:true});const timer=setTimeout(()=>{no(Error('Host unavailable. Keep the host tab open and check your network.'));c.close();},10000);
      c.on('open',()=>{clearTimeout(timer);conn=c;ok(c);});c.on('error',e=>{clearTimeout(timer);no(e);});
      c.on('data',m=>{const done=pending.get(m?.id);if(done)done(m);});
    });try{return await connecting;}finally{connecting=null;}
  }
  return async(op,data)=>{const c=await connect(),id=crypto.randomUUID();return new Promise((ok,no)=>{
    const timer=setTimeout(()=>{pending.delete(id);no(Error('Host did not respond. Keep the host tab open.'));},7000);
    pending.set(id,m=>{clearTimeout(timer);pending.delete(id);m.error?no(Error(m.error)):ok(m.value);});c.send({id,op,data,token});
  });};
};
