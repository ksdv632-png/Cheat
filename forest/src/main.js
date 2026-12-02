(function(){
 let started=false;
 function begin(newGame){
  try{NF.game.init(!!newGame)}catch(e){console.error('game.init',e)}
  if(NF.ui.hideMenu)NF.ui.hideMenu();
  if(!started){started=true;if(NF.core.start)NF.core.start()}
  if(NF.core.setPaused)NF.core.setPaused(false);
 }
 function boot(){
  if(NF.core.init)NF.core.init();
  NF.ui.onStart=begin;
  NF.ui.init();
  NF.ui.showMenu();
  window.NF_begin=begin;
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})();
