(function(){const NF=window.NF=window.NF||{};const L={};
NF.on=(e,f)=>{(L[e]=L[e]||[]).push(f)};NF.off=(e,f)=>{L[e]=(L[e]||[]).filter(x=>x!==f)};
NF.emit=(e,d)=>{(L[e]||[]).slice().forEach(f=>{try{f(d)}catch(err){console.error('NF event',e,err)}})};
NF.cfg={worldSize:400,dayLen:150,nightLen:120,maxNights:99,quality:'medium'};
try{const q=JSON.parse(localStorage.getItem('nf_set')||'{}').quality;if(q)NF.cfg.quality=q}catch(e){}
})();
