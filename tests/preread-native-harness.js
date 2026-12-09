// Disposable full-text preread and cached brief checks.
function startup(){(async()=>{const results=[],output='__OUTPUT__';let debug=()=>({});const check=(v,s)=>{if(!v)throw Error(s);results.push(s);};const wait=async(fn,s)=>{for(let i=0;i<300;i++){if(fn())return;await Zotero.Promise.delay(50);}throw Error('Timeout: '+s);};try{
 await Zotero.uiReadyPromise;await Zotero.initializationPromise;await Zotero.Libraries.userLibrary.waitForDataLoad('item');await wait(()=>Zotero.PaperCompanion,'plugin');const pc=Zotero.PaperCompanion;let requests=0,bodies=[];
 pc.request=async(_,{body,onChunk})=>{requests++;const b=JSON.parse(body);bodies.push(b);if(onChunk)onChunk('data: '+JSON.stringify({choices:[{delta:{content:'ANSWER [S1]'},finish_reason:'stop'}]})+'\n\n');else return{choices:[{finish_reason:'stop',message:{content:'PREREAD_BRIEF_MARKER\n\nMethod: control and spill risk. Evidence: physical page 2.'}}]};};
 const parent=new Zotero.Item('journalArticle');parent.setField('title','Preread fixture');await parent.saveTx();const attachment=await Zotero.Attachments.importFromFile({file:'__PDF__',parentItemID:parent.id});await Zotero.Reader.open(attachment.id);await pc.openPanel({readerID:attachment.id});await wait(()=>pc.panel?.document?.body?.dataset?.ready==='true','panel');const paper=await pc.paperInfo(attachment.id),win=pc.panel,el=id=>win.document.getElementById(id);debug=()=>({requests,notice:el('notice').textContent,status:el('preread-status').textContent,state:el('preread-state').textContent,button:el('chat-preread-open').textContent});
 check(requests===0,'opening sidebar does not initiate model prereading');await pc.saveSettings({chatProvider:'deepseek'},'fake-preread-key');await wait(()=>el('chat-preread-open').textContent.includes('未准备'),'initial PDF state');el('chat-preread-open').click();await wait(()=>el('reading-dialog').open&&win.document.activeElement===el('preread-plan'),'reading dialog');check(requests===0&&el('preread-start')&&!el('notebook-open')&&typeof pc.copyPaperForNotebook==='undefined'&&typeof pc.revealPaperPDF==='undefined','reading dialog retains preread without the cancelled integration or its helpers');check(el('chat-preread-open').textContent.includes('未准备'),'chat exposes an unprepared reading state before local extraction');
 check(el('preread-start').disabled,'model reading waits for a local scope and cost preview');el('preread-plan').click();await wait(()=>!el('preread-plan').disabled&&!el('preread-start').disabled,'preflight');check(requests===0&&el('preread-plan-info').textContent.includes('字符')&&el('preread-plan-info').textContent.includes('非费用上限'),'preflight reports scope and a qualified cost reference without contacting the provider');
 await wait(()=>el('chat-preread-open').textContent.includes('已提取'),'local extracted state');check(requests===0&&el('preread-state').textContent.includes('尚未模型预读'),'extracted text is never presented as a completed model preread');
 const capture=async name=>{await Zotero.Promise.delay(120);const c=win.document.createElement('canvas');c.width=win.innerWidth;c.height=win.innerHeight;c.getContext('2d').drawWindow(win,0,0,c.width,c.height,'white');await IOUtils.write(PathUtils.join(PathUtils.parent(output),name+'.png'),Uint8Array.from(atob(c.toDataURL().split(',')[1]),v=>v.charCodeAt(0)));};el('preread-plan-info').scrollIntoView({block:'center'});await capture('preread-plan');
 el('preread-start').click();await wait(()=>el('preread-status').textContent.includes('预读完成')&&!pc.preread.jobs.size,'model preread');const paths=await pc.files.ensure(paper);
 await wait(()=>el('chat-preread-open').textContent.includes('已预读'),'completed state');check(el('preread-state').textContent.includes('不是模型永久记忆'),'completed preread states the local brief is not permanent model memory');
 check(requests===1&&bodies[0].messages[1].content.includes('PAGE_ONE_MARKER')&&bodies[0].messages[1].content.includes('PAGE_TWO_MARKER'),'manual preread sends every extracted page to the selected model once');
 check((await IOUtils.readUTF8(paths.preread)).includes('PREREAD_BRIEF_MARKER')&&pc.usage.data.records[0].feature==='preread','model reading brief is colocated with paper and usage is recorded separately');
 el('preread-start').click();await wait(()=>el('preread-status').textContent.includes('复用'),'reuse');check(requests===1,'reusing unchanged preread does not consume another model call');
 const context=await pc.reading.prepare(paper.id,'spill risk',{first:true}),index=await pc.reading.load(paper.id);check(context.text.includes('PREREAD_BRIEF_MARKER')&&context.references.reduce((n,r)=>n+r.text.length,0)<index.data.characters,'future context combines saved brief and retrieved excerpts without retransmitting the complete original');
 el('reading-close').click();el('prompt').value='What does the experiment support?';el('send').click();await wait(()=>!pc.chatBusy&&requests===2&&win.document.querySelector('.message-evidence-summary'),'answer with visible evidence');check(win.document.querySelector('.message-evidence-summary').textContent.includes('预读提要'),'reply states its source coverage before the answer');await capture('answer-coverage');check(requests===2&&JSON.stringify(bodies[1]).includes('PREREAD_BRIEF_MARKER'),'actual follow-up question automatically reuses the preread brief');
 check((await pc.session(paper.key)).messages.length===2,'prereading does not create fake user questions in chat history');
 let launched;pc.launchLocalDocument=path=>{launched=path;return false;};
 check(el('chat-preread-start').textContent==='查看提要','completed sidebar action names the saved brief');
 el('chat-preread-start').click();await wait(()=>launched===paths.preread,'view saved brief');
 check(requests===2,'viewing the brief from chat opens the local document without a new request');
 const location=await pc.changePaperFolder(paper,pc.dir);check((await IOUtils.readUTF8(location.preread)).includes('PREREAD_BRIEF_MARKER')&&await IOUtils.exists(paths.preread),'changing paper folder copies preread files and preserves the originals');
 const resumed=new pc.preread.constructor(pc);check((await resumed.read(paper)).text.includes('PREREAD_BRIEF_MARKER'),'preread context persists across helper reinitialization');
 pc.preread.status.clear();pc.reading.memory.clear();win.dispatchEvent(new win.Event('focus'));await wait(()=>el('chat-preread-open').textContent.includes('已预读'),'reloaded local state');check((await resumed.describe(paper)).state==='ready'&&requests===2,'saved reading state survives reinitialization without a model request');
 const originalPath=await pc.pdfSource(paper),oldBytes=await IOUtils.read(originalPath),suffix=new TextEncoder().encode('\n% synthetic revision for status check\n'),newBytes=new Uint8Array(oldBytes.length+suffix.length);newBytes.set(oldBytes);newBytes.set(suffix,oldBytes.length);await IOUtils.write(originalPath,newBytes);win.dispatchEvent(new win.Event('focus'));await wait(()=>el('chat-preread-open').textContent.includes('需更新'),'stale local state');check(el('preread-state').textContent.includes('不会加入后续问答')&&el('preread-start').disabled&&requests===2,'changed PDF marks the brief stale and invalidates the paid plan without sending anything');el('reading-open').click();await wait(()=>el('reading-dialog').open,'stale dialog');el('preread-state').scrollIntoView({block:'center'});await capture('reading-stale');
 el('reading-close').click();await capture('start-preread');el('chat-preread-start').click();
 await wait(()=>requests===3&&el('chat-preread-start').textContent==='查看提要','one-click update for changed PDF');
 check(!el('reading-dialog').open,'one explicit click updates a stale brief without a separate preview');

 const second=new Zotero.Item('journalArticle');second.setField('title','One-click preread fixture');await second.saveTx();
 const secondPDF=await Zotero.Attachments.importFromFile({file:'__PDF__',parentItemID:second.id});
 await pc.saveSettings({smartReading:false,chatOptionsCollapsed:true});
 await Zotero.Reader.open(secondPDF.id);await pc.openPanel({readerID:secondPDF.id});
 await wait(()=>pc.panel?.document.getElementById('paper')?.value===String(secondPDF.id)&&pc.panel.document.body.dataset.ready==='true','second paper sidebar');
 const directWin=pc.panel,directDoc=directWin.document,button=id=>directDoc.getElementById(id);
 const start=button('chat-preread-start'),more=button('chat-preread-open'),dialog=button('reading-dialog');
 await wait(()=>more.title.includes('未准备')&&!start.disabled&&button('chat-options').hidden,'fresh paper with collapsed tools');
 const frame=directWin.frameElement,previousWidth=frame.style.width;frame.style.width='260px';
 await wait(()=>directWin.innerWidth===260,'narrow preread toolbar');
 const clickable=node=>{
   const box=node.getBoundingClientRect();
   return box.width>0 && box.left>=0 && box.right<=directWin.innerWidth && node.contains(directDoc.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
 };
 check(start.textContent==='开始预读'&&clickable(start)&&clickable(more)&&button('preread-start').disabled&&!dialog.open&&requests===3,'fresh PDF shows a clickable start and separate preview at 260px before any preparation');
 const freshPaper=await pc.paperInfo(secondPDF.id),originalRequest=pc.request;
 let release,entered=0;const gate=new Promise(resolve=>{release=resolve;});
 pc.request=async(...args)=>{entered++;await gate;return originalRequest(...args);};
 try{
   start.click();start.click();await wait(()=>entered>0,'single-click model request');
   check(entered===1&&start.disabled&&start.textContent==='预读中'&&!dialog.open,'one click starts model prereading directly and repeated clicks cannot submit again');
   const stop=button('preread-stop');
   more.click();await wait(()=>dialog.open&&!stop.hidden&&clickable(stop),'visible stop in progress details');
   check(button('preread-status').textContent.includes('1/1'),'details show the current segment for the running one-click job');
   stop.click();
   check(pc.preread.controllers.get(freshPaper.key)?.signal.aborted,'the visible Stop action cancels the one-click job');
 }catch(error){
   const stop=button('preread-stop');
   const snapshot={paper:button('paper').value,notice:button('notice').textContent,open:dialog.open,
     active:directDoc.activeElement?.id,stopHidden:stop.hidden,stopDisabled:stop.disabled,
     moreDisabled:more.disabled,heading:button('preread-state').textContent,detail:button('preread-status').textContent,
     jobCount:pc.preread.jobs.size,frameFocused:directDoc.hasFocus()};
   debug=()=>snapshot;throw error;
 }finally{release();pc.request=originalRequest;frame.style.width=previousWidth;}
 await wait(()=>!pc.preread.jobs.size&&!start.disabled&&button('preread-status').textContent.includes('已停止'),'cancellation finished');
 check(!await pc.preread.read(freshPaper)&&!pc.settings.smartReading,'stopping leaves the fresh paper without a completed brief');
 const callsBeforeRetry=requests;
 button('reading-close').click();start.click();
 await wait(()=>start.textContent==='查看提要'&&pc.settings.smartReading&&!pc.preread.jobs.size,'direct preread saved');
 const freshPaths=await pc.files.ensure(freshPaper);
 check(requests===callsBeforeRetry+1&&(await IOUtils.readUTF8(freshPaths.preread)).includes('PREREAD_BRIEF_MARKER'),'a single click after stopping produces the fresh paper brief even when smart reading was off');
 await IOUtils.writeUTF8(output,JSON.stringify({ok:true,version:Zotero.version,results},null,2));
}catch(e){await IOUtils.writeUTF8(output,JSON.stringify({ok:false,error:e.message,stack:e.stack,debug:debug(),results},null,2));}finally{Services.startup.quit(Ci.nsIAppStartup.eAttemptQuit);}})();}function shutdown(){}function install(){}function uninstall(){}
