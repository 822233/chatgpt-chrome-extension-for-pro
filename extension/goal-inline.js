'use strict';

// Presentation only: the worker and existing guarded sender own authorization.
(function(root) {
  let instance=0;
  function create({document,getUrl,request,diagnose=null,version='',subscribe=()=>()=>{},alive=()=>true,composerActivity=()=>'unknown'}) {
    const policy=root.ChatGPTGoalPolicy;
    const displayReason=value=>typeof value==='string'?({"Восстановление запроса завершилось ошибкой":"请求恢复失败","Модель ответила точным маркером GOAL_BLOCKED":"模型返回了 GOAL_BLOCKED 阻塞标记","Отправка отменена: Нет сохранённого разрешения на эту автоматическую отправку":"自动发送已取消：缺少已保存的发送授权","Не удалось дождаться готовности нового чата":"等待新对话就绪超时","Кнопка нового чата недоступна":"新建对话按钮不可用","Исходный чат или запрос изменился; переход отменён":"源对话或请求发生变化，已取消迁移","В исходном чате идёт генерация; переход отменён":"源对话仍在生成，已取消迁移","Неподтверждённая отправка пережила перезапуск; автоматический повтор запрещён":"重启后仍无法确认上一次发送结果，已禁止自动重试","Не удалось подтвердить отправку":"无法确认消息是否已发送","Чат изменился":"对话已发生变化","Вкладка Goal закрыта":"目标任务所在标签页已关闭","Используйте Goal рядом с полем нового сообщения":"请在新消息输入框旁启用目标任务","Goal ещё ожидает первое сообщение":"目标任务仍在等待首条消息","Goal доступен только в сохранённом чате ChatGPT":"目标任务只能在已保存的 ChatGPT 对话中使用","Вкладка Goal не подтверждена":"未能确认目标任务所在的标签页","Goal доступен только на странице чата ChatGPT":"目标任务只能在 ChatGPT 对话页面使用","Предыдущая отправка не подтверждена; для нового Goal используйте другой чат в другой вкладке или вручную разберите журнал":"上一次发送尚未得到确认；如需启动新目标，请改用另一个标签页中的对话，或先手动检查活动日志","Для этого чата уже запущена цель. Сначала остановите её":"此对话已经启动目标任务，请先停止现有任务","Предыдущая ручная цель ещё активна; сначала явно выключите Goal":"上一个手动目标仍处于活动状态，请先明确关闭目标任务","Ручная отправка Goal уже ожидает подтверждения; сначала явно выключите Goal":"手动发送的目标任务仍在等待确认，请先明确关闭目标任务","Ручная отправка Goal не относится к свежему включению":"手动发送与本次新启用的目标任务不匹配","Ручная цель должна содержать точный текст до 10000 символов":"手动目标必须包含准确文本，且不超过 10000 个字符","Исходное сообщение Goal относится к другому чату":"目标任务的原始消息属于另一个对话","Автоматическое продолжение не подтверждено":"自动续接尚未得到确认","Лимит продолжений исчерпан":"已达到自动续接次数上限","Сохранённая цель не найдена":"未找到已保存的目标任务","Вкладка перешла в другой чат":"当前标签页已切换到另一个对话","Обработчик Goal недоступен во вкладке":"当前标签页中的目标任务处理器不可用","Время Goal истекло":"目标任务已超过时间限制","Остановлено пользователем":"已由用户停止","Goal изменил чат или операцию":"目标任务对应的对话或操作已发生变化"})[value]||value:value;
    if(!policy)throw Error('目标策略模块未加载');
    const win=document.defaultView||root;
    const prefix='chatgpt-goal-inline-'+(++instance);
    const ownerToken=prefix+'-'+Math.random().toString(36).slice(2);
    const ownerAttribute='data-chatgpt-goal-inline-owner';
    let ownsDOM=false;
    let disposed=false,route=null,epoch=0,sequence=0,record=null,composer=null,loaded=false,loading=false,ownTabId=null;
    let busy=false,arming=null,pendingRefresh=false,error='',open=false,anchor=null,editor=null,layoutItem=null,hydrated=null;
    const cleanups=[];
    let observer=null,binding=null,bindTimer=null,bindGeneration=0,failedBinding=null;
    const ROOT_URL='https://chatgpt.com/';
    const BIND_WINDOW=30*60*1000;
    const node=(tag,attrs={},text='')=>{
      const el=document.createElement(tag);
      for(const [name,value] of Object.entries(attrs))el.setAttribute(name,value);
      if(text)el.textContent=text;
      return el;
    };
    const listen=(target,type,fn,options)=>{
      target.addEventListener(type,fn,options);
      cleanups.push(()=>target.removeEventListener(type,fn,options));
    };
    const valid=()=>!disposed&&alive()&&(!ownsDOM||document.documentElement?.getAttribute(ownerAttribute)===ownerToken);
    const current=()=>policy.pageUrl(getUrl());
    const armed=()=>['armed','intent'].includes(composer?.phase);
    const restorableArmed=()=>composer?.phase==='armed'&&composer.url===ROOT_URL&&
      !composer.requestCandidateAmbiguous&&!!composer.requestCandidate?.submission?.userText&&!!policy.canonical(route);
    const savedObjective=()=>composer?.phase==='intent'?composer.intent?.text:restorableArmed()?composer.requestCandidate.submission.userText:'';
    const resumableStopped=()=>record?.phase==='stopped'&&(!!record.operation||!!record.stoppedReconciliation&&
      Date.now()<record.deadlineAt&&record.continuations<record.maxContinuations);
    const resumableUnknown=()=>record?.phase==='blocked'&&['intent','reserved','clicked'].includes(record.operation?.status);
    const active=()=>!!record&&!['completed','blocked','stopped','moved'].includes(record.phase);
    const banner=node('div',{class:'cggi-banner','data-chatgpt-goal-inline':'banner'});
    const bannerStatus=node('strong'),bannerText=node('span',{class:'cggi-summary'}),bannerTime=node('span');
    banner.append(bannerStatus,bannerText,bannerTime);
    const icons={
      stop:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
      pause:'<circle cx="12" cy="12" r="9"/><path d="M10 9v6m4-6v6"/>',
      resume:'<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>',
      expand:'<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>'
    };
    const bannerActions={};
    for(const [action,label] of [['stop','停止目标任务'],['pause','暂停目标任务'],['resume','恢复目标任务'],['expand','目标任务详情']]) {
      const button=node('button',{type:'button','aria-label':label,title:label});
      button.innerHTML='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[action]+'</svg>';
      bannerActions[action]=button;
      banner.append(button);
      listen(button,'click',event=>{event.stopPropagation();if(consent(event,button))action==='expand'?show(!open):void act(action);});
    }
    banner.hidden=true;
    let elapsedId=null,elapsedBase=0,elapsedSince=null,pageOpen=true;
    function updateElapsed() {
      const id=record?.id||null, now=Date.now();
      if(elapsedId&&elapsedSince!==null) {
        elapsedBase+=Math.max(0,now-elapsedSince);
        try{win.localStorage.setItem('cggi-elapsed:'+elapsedId,String(elapsedBase));}catch{}
      }
      if(id!==elapsedId) {
        elapsedId=id;elapsedBase=0;
        try{if(id)elapsedBase=Math.max(0,Number(win.localStorage.getItem('cggi-elapsed:'+id))||0);}catch{}
      }
      const activity=record?.phase==='waiting'?composerActivity():null;
      if(activity!==null) {
        const label='◎ '+(activity==='generating'?'执行中':record.manualPending?'正在确认消息':
          activity==='idle'?'等待继续':'正在检查对话');
        if(bannerStatus.textContent!==label)bannerStatus.textContent=label;
      }
      elapsedSince=(activity===null||activity==='generating')&&pageOpen&&id&&active()&&record.phase!=='paused'&&!record.pauseRequested&&!record.stopRequested?now:null;
      const seconds=Math.floor(elapsedBase/1000),minutes=Math.floor(seconds/60);
      const elapsedText=id?(minutes>=60?Math.floor(minutes/60)+'h '+minutes%60+'m':minutes?minutes+'m':seconds+'s'):'';
      if(bannerTime.textContent!==elapsedText)bannerTime.textContent=elapsedText;
    }
    const elapsedTimer=win.setInterval?.(updateElapsed,1000);
    listen(win,'pagehide',()=>{pageOpen=false;updateElapsed();});
    listen(win,'pageshow',()=>{pageOpen=true;updateElapsed();});
    const controls=node('span',{'data-chatgpt-goal-inline':'controls','data-chatgpt-goal-version':version,class:'cggi-controls'});
    const toggle=node('button',{type:'button',role:'switch','aria-label':'目标任务','aria-checked':'false',class:'cggi-switch'},'目标任务');
    const track=node('span',{'aria-hidden':'true',class:'cggi-track'});
    toggle.append(track);
    const details=node('button',{type:'button','aria-label':'目标任务设置','aria-haspopup':'dialog','aria-controls':prefix,class:'cggi-details'},'⋯');
    controls.append(toggle,details);
    const panel=node('section',{id:prefix,role:'dialog','aria-modal':'false','aria-labelledby':prefix+'-title','data-chatgpt-goal-inline':'panel',class:'cggi-panel'});
    panel.hidden=true;
    const header=node('div',{class:'cggi-header'});
    header.append(node('strong',{id:prefix+'-title'},'目标任务'));
    const close=node('button',{type:'button','aria-label':'关闭目标任务设置',class:'cggi-close'},'×');
    header.append(close);
    panel.append(header);
    const status=node('p',{role:'status','aria-live':'polite',class:'cggi-status'});
    panel.append(status);
    const fields={};
    function field(name,title,tag,attrs={}) {
      const label=node('label',{for:prefix+'-'+name},title);
      const input=node(tag,{id:prefix+'-'+name,'data-goal-field':name,...attrs});
      panel.append(label,input);
      fields[name]=input;
      return input;
    }
    const objective=node('p',{'data-goal-objective':'',class:'cggi-status'});
    objective.hidden=true;panel.append(objective);
    field('rules','完成条件（可选）','textarea',{rows:'2',maxlength:'5000'});
    const limits=node('div',{class:'cggi-limits'});
    for(const [name,title,max] of [['maxContinuations','自动续接次数',100],['maxMinutes','时间限制（分钟）',1440]]) {
      const group=node('div');
      const label=node('label',{for:prefix+'-'+name},title);
      const input=node('input',{id:prefix+'-'+name,'data-goal-field':name,type:'number',min:'1',max:String(max),step:'1'});
      fields[name]=input;
      group.append(label,input);limits.append(group);
    }
    panel.append(limits);
    panel.append(node('p',{class:'cggi-note'},'请在 ChatGPT 输入框中填写目标并手动发送。首次回复后，目标任务会检查是否完成。模型仅在确认目标全部完成时返回 GOAL_COMPLETE；遇到无法继续的真实阻碍时返回 GOAL_BLOCKED。'));
    const actions=node('div',{class:'cggi-actions'}),buttons={};
    for(const [action,title] of [['restore','恢复已保存的目标'],['pause','暂停'],['resume','继续'],['stop','停止目标任务']]) {
      const button=node('button',{type:'button','data-goal-action':action},title);
      buttons[action]=button;actions.append(button);
      // Shared page DOM is not authority to change durable Goal state.
      listen(button,'click',event=>{if(consent(event,button))void act(action);});
    }
    panel.append(actions);
    const style=node('style',{'data-chatgpt-goal-inline':'style'});
    style.textContent=`
.cggi-banner{position:relative;z-index:1;box-sizing:border-box;width:100%;min-width:0;display:flex;align-items:center;gap:10px;padding:9px 16px;border:1px solid rgba(127,127,127,.25);border-radius:18px 18px 0 0;background:#ececec;color:inherit;text-align:left;font:inherit;cursor:pointer}
html.dark .cggi-banner,[data-theme=dark] .cggi-banner{background:#242424}
@media(prefers-color-scheme:dark){html:not(.light):not([data-theme=light]) .cggi-banner{background:#242424}}
.cggi-banner[hidden],.cggi-banner button[hidden]{display:none}
.cggi-banner button{display:grid;place-items:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:7px;background:none;color:inherit;opacity:.65;cursor:pointer}
.cggi-banner button:hover{background:rgba(127,127,127,.17);opacity:1}.cggi-banner button:disabled{opacity:.3;cursor:default}
.cggi-banner:not([hidden])+form,.cggi-banner:not([hidden])+form [data-composer-body],.cggi-banner:not([hidden])+form [data-composer-surface],.cggi-banner:not([hidden])+form [data-composer-layout],.cggi-banner:not([hidden])+[data-composer-body]{border-top-left-radius:0!important;border-top-right-radius:0!important}
.cggi-banner strong,.cggi-banner span:nth-child(3){white-space:nowrap;font-size:12px}.cggi-banner .cggi-summary{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.78}
.cggi-controls{display:inline-flex;align-items:center;gap:1px;flex-shrink:0;margin-inline-start:6px;color:inherit;font:500 12px/1.2 system-ui,sans-serif}
.cggi-controls button{box-sizing:border-box;color:inherit;font:inherit;cursor:pointer;background:transparent;border:0}
.cggi-switch{display:inline-flex;align-items:center;gap:6px;min-height:30px;border-radius:16px!important;padding:4px 6px!important}
.cggi-switch:hover,.cggi-details:hover{background:rgba(127,127,127,.15)}
.cggi-track{width:25px;height:15px;border-radius:12px;background:#8b8b8b;display:inline-block;position:relative}
.cggi-track:after{content:'';position:absolute;width:11px;height:11px;left:2px;top:2px;border-radius:50%;background:white}
.cggi-switch[aria-checked=true] .cggi-track{background:#16895a}.cggi-switch[aria-checked=true] .cggi-track:after{left:12px}
.cggi-details{padding:4px!important;min-width:24px;min-height:30px;border-radius:12px;font-size:18px!important}
.cggi-controls button:disabled{opacity:.5;cursor:default}.cggi-controls button:focus-visible,.cggi-panel button:focus-visible{outline:2px solid #358af0;outline-offset:2px}
.cggi-panel{box-sizing:border-box;position:fixed;z-index:2147483646;width:360px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow:auto;overscroll-behavior:contain;padding:16px;border:1px solid #d3d3d3;border-radius:16px;background:#fff;color:#202123;box-shadow:0 8px 36px #0003;font:13px/1.45 system-ui,sans-serif;color-scheme:light}
.cggi-panel[hidden]{display:none!important}[data-goal-objective]{white-space:pre-wrap}.cggi-header{display:flex;justify-content:space-between;align-items:center;font-size:16px}.cggi-panel button{font:inherit;cursor:pointer;border:1px solid #ccc;border-radius:8px;padding:7px 10px;background:transparent;color:inherit}.cggi-close{border:0!important;font-size:22px!important;padding:0 5px!important}.cggi-panel label{display:block;font-weight:500;margin-top:10px}.cggi-panel textarea,.cggi-panel input{display:block;box-sizing:border-box;width:100%;margin-top:4px;border:1px solid #b6b6b6;border-radius:8px;padding:8px;background:transparent;color:inherit;font:inherit}.cggi-panel textarea{resize:vertical;min-height:50px;max-height:25vh}.cggi-panel :disabled{opacity:.55;cursor:default}.cggi-limits{display:flex;gap:12px}.cggi-limits>div{flex:1;min-width:0}.cggi-status{overflow-wrap:anywhere;margin:10px 0}.cggi-note{font-size:11px;opacity:.7}.cggi-actions{display:flex;flex-wrap:wrap;gap:8px}
html.dark .cggi-panel,[data-theme=dark] .cggi-panel{background:#242424;color:#ececec;border-color:#555;color-scheme:dark}
@media(prefers-color-scheme:dark){html:not(.light):not([data-theme=light]) .cggi-panel{background:#242424;color:#ececec;border-color:#555;color-scheme:dark}}
`;
    function resetFields() {
      fields.rules.value='';
      fields.maxContinuations.value=String(policy.DEFAULTS.maxContinuations);fields.maxMinutes.value=String(policy.DEFAULTS.maxMinutes);
      hydrated=null;
    }
    resetFields();
    const phases={preparing:'正在准备消息',sending:'正在发送已授权的消息',clicked:'等待发送确认',waiting:'执行中',recovering:'正在恢复请求',handoff:'正在迁移到新对话',paused:'已暂停',completed:'模型已声明 GOAL_COMPLETE',blocked:'遇到阻碍',stopped:'已停止',moved:'已迁移到新对话'};
    const phaseLabel=value=>value?.resumeRequested?'已排队等待继续':value?.phase!=='blocked'?(phases[value?.phase]||value?.phase):
      value.reason==='Модель ответила точным маркером GOAL_BLOCKED'?'已阻塞':
      value.reason==='Восстановление запроса завершилось ошибкой'?'恢复流程已暂停':
      value.operation?.status==='reserved'?'发送已暂停':'需要检查';
    function render() {
      if(!valid())return;
      const goalText=record?.goal||savedObjective();
      banner.hidden=!goalText||record?.phase==='moved';
      bannerStatus.textContent='◎ '+(record?phaseLabel(record):'目标任务待启动');
      bannerText.textContent=goalText||'';
      banner.title=goalText||'';
      updateElapsed();
      const on=(active()&&!record.stopRequested)||record?.resumeRequested===true||armed();
      toggle.setAttribute('aria-checked',String(on));
      toggle.disabled=!route||(loading&&!loaded)||busy||(!loaded&&!error)||(!on&&(!!record?.operation||record?.phase==='blocked')&&!resumableStopped()&&!resumableUnknown());
      toggle.title=!route?'请在 ChatGPT 对话页面使用目标任务':!loaded&&error?'重新加载目标任务':active()?'停止目标任务的自动续接':armed()?'关闭目标任务':'为下一条由你发送的消息启用目标任务';
      details.setAttribute('aria-expanded',String(open));
      const editable=!!route&&loaded&&!loading&&!busy&&!active()&&!armed()&&!resumableStopped();
      const paused=resumableStopped()||resumableUnknown()||record?.phase==='paused'||record?.phase==='handoff'&&record.preHandoffPhase==='paused'||
        record?.phase==='blocked'&&!record.operation&&
        ['Восстановление запроса завершилось ошибкой','Модель ответила точным маркером GOAL_BLOCKED'].includes(record.reason);
      for(const input of Object.values(fields))input.disabled=!editable;
      const restorable=!record&&(composer?.phase==='intent'||restorableArmed())&&Boolean(policy.canonical(route));
      buttons.restore.hidden=!restorable;
      buttons.restore.disabled=busy||loading||!loaded;
      buttons.pause.hidden=!active()||paused;
      buttons.resume.hidden=!paused;
      buttons.stop.hidden=!active()&&record?.phase!=='blocked';
      buttons.pause.disabled=busy||loading||!loaded||!!record?.pauseRequested||!!record?.stopRequested;
      buttons.resume.disabled=busy||loading||!loaded||!!record?.operation&&!resumableStopped()&&!resumableUnknown()||!!record?.resumeRequested;
      buttons.stop.disabled=busy||loading||!loaded||!!record?.stopRequested;
      for(const action of ['stop','pause','resume']) {
        bannerActions[action].hidden=buttons[action].hidden;
        bannerActions[action].disabled=buttons[action].disabled;
      }
      objective.hidden=!record?.goal&&!(restorable&&savedObjective());
      objective.textContent=restorable?'已保存的目标：'+savedObjective():record?.goal?'目标：'+record.goal+(record.supplements||[]).map((item,index)=>'\n\n补充说明 '+(index+1)+'：'+item.userText).join(''):'';
      let message=!route?'请打开一个 ChatGPT 对话以使用目标任务。':!loaded?'正在加载目标任务…':'当前未启用。请打开目标任务开关，在输入框中填写目标并手动发送。';
      if(record) {
        message=phaseLabel(record)+' · '+record.continuations+' / '+record.maxContinuations+' 次续接';
        if(record.deadlineAt)message+=' · 截止时间：'+new Date(record.deadlineAt).toLocaleTimeString();
        if(record.reason)message+=' · '+displayReason(record.reason);
        if(record.recoveryJournalFailure)message+=' · 最近一次恢复检查无法验证活动日志。目标和历史记录已保留，未授权任何恢复发送。请检查活动日志。';
        if(record.operation&&['blocked','stopped'].includes(record.phase))message+=record.operation.status==='reserved'
          ?' · 上一条消息尚未发送。点击继续后会先核对已保存的操作，不会盲目重复发送。'
          :' · 上一次发送结果尚未确认。继续前会先核对发送状态；目标和历史记录均已保存。';
        if(record.phase==='blocked'&&!paused)message+=' · 继续前请检查活动日志。';
      }
      if(composer?.phase==='armed')message='已启用。请在输入框中填写目标并手动发送；如需修改设置，请先关闭目标任务。';
      if(restorableArmed())message='首条消息已保存。点击“恢复已保存的目标”即可确认目标任务，不会重新发送首条消息。';
      if(composer?.phase==='intent')message='正在等待确认。目标内容已保存，后台会继续核验，不会重复发送你的消息。';
      status.textContent=error?displayReason(error):(busy?'正在保存目标任务…':message);
      toggle.setAttribute('aria-description',status.textContent);
      if(open)position();
    }
    function hydrate() {
      const source=active()?record:armed()?composer.config:record;
      const key=active()?'goal:'+record.id:armed()?'composer:'+composer.id:record?'goal:'+record.id:null;
      if(source&&key!==hydrated) {
        fields.rules.value=source.rules||'';
        fields.maxContinuations.value=String(source.maxContinuations);
        fields.maxMinutes.value=String(source.maxMinutes);hydrated=key;
      }
    }
    function position() {
      if(!open||!controls.isConnected)return;
      const rect=controls.getBoundingClientRect();
      const width=win.innerWidth||1024,height=win.innerHeight||768;
      const box=panel.getBoundingClientRect();
      panel.style.left=Math.max(12,Math.min(rect.left,width-(box.width||360)-12))+'px';
      panel.style.top=Math.max(12,Math.min(rect.top-(box.height||400)-8,height-(box.height||400)-12))+'px';
    }
    function show(value,focus=true) {
      if(!valid()||(value&&!document.body))return;
      open=value;
      if(open) {
        if(!panel.isConnected)document.body.append(panel);
        panel.hidden=false;render();
        if(typeof diagnose==='function') {
          const url=route,revision=epoch;
          controls.setAttribute('data-chatgpt-goal-background','checking');
          Promise.resolve().then(()=>diagnose(url)).then(result=>{
            if(!valid()||route!==url||epoch!==revision)return;
            const stage=result?.ok===true?(result.startupRecovered===true?result.queue?.stage:result.startupStage||'startup'):'unavailable';
            controls.setAttribute('data-chatgpt-goal-background',['startup','recovering-saved-state','initializing-journal','failed','idle','recovery','operation'].includes(stage)?stage:'unavailable');
            if(result?.ok===true&&typeof result.version==='string')controls.setAttribute('data-chatgpt-goal-worker-version',result.version);
          }).catch(()=>{if(valid()&&route===url&&epoch===revision)controls.setAttribute('data-chatgpt-goal-background','unavailable');});
        }
        if(focus)(active()||armed()?close:route&&loaded?fields.rules:close).focus();
      } else {
        panel.hidden=true;render();
        if(details.isConnected)details.focus();
      }
    }
    function bindingFailure(message) {
      binding.stopped=true;error=message;
      failedBinding={id:binding.id,message};
    }
    function stopBinding() {
      bindGeneration++;
      if(bindTimer!==null)win.clearTimeout(bindTimer);
      bindTimer=null;binding=null;
    }
    function temporaryAllocation() {
      const temporary=policy.temporaryPageUrl(getUrl());
      if(!temporary||!binding||binding.origin!==ROOT_URL||route!==ROOT_URL||
          binding.temporary&&binding.temporary!==temporary)return false;
      binding.temporary=temporary;
      return true;
    }
    function syncRoute() {
      const next=current();
      if(next===route)return false;
      if(temporaryAllocation())return false;
      const allocation=binding&&binding.origin===ROOT_URL&&route===ROOT_URL&&!!policy.canonical(next)&&
        (!binding.allocated||binding.allocated===next);
      route=next;epoch++;sequence++;
      if(allocation) {
        binding.allocated=next;
        // The obsolete root read can no longer clear its own loading flag.
        // Keep a captured Arm/intent action's separate busy ownership intact.
        loading=false;pendingRefresh=false;
        if(record&&policy.canonical(record.url)!==next)record=null;
        return true;
      }
      stopBinding();arming=null;record=null;composer=null;loaded=false;loading=false;busy=false;pendingRefresh=false;error='';failedBinding=null;
      open=false;panel.hidden=true;resetFields();render();
      return true;
    }
    function visible(el) {
      if(!el.isConnected||el.closest('[hidden],[inert],[aria-hidden="true"],[data-app-shell-active-page="false"]'))return false;
      const computed=win.getComputedStyle?.(el);
      if(computed?.display==='none'||['hidden','collapse'].includes(computed?.visibility))return false;
      const rects=typeof el.getClientRects==='function'?Array.from(el.getClientRects()):[el.getBoundingClientRect()];
      return rects.some(rect=>rect.width>0&&rect.height>0);
    }
    function consent(event,control) {
      return event.isTrusted===true&&!control.disabled&&!control.hidden&&visible(control);
    }
    function inlineItem(reasoning,composer) {
      // The native effort button can be block-level inside inline/block wrappers.
      // Join the nearest existing horizontal row as its own layout item.
      let item=reasoning,parent=item.parentElement;
      while(parent&&parent!==composer) {
        const computed=win.getComputedStyle?.(parent);
        if(['flex','inline-flex'].includes(computed?.display)&&
            !['column','column-reverse'].includes(computed?.flexDirection))return item;
        item=parent;parent=item.parentElement;
      }
      return reasoning;
    }
    function attach() {
      // Streaming mutations do not rescan the conversation while our anchor lives.
      if(anchor?.isConnected&&editor?.isConnected&&controls.isConnected&&controls.previousElementSibling===layoutItem&&visible(anchor)&&visible(editor))return;
      controls.remove();banner.remove();anchor=null;editor=null;layoutItem=null;
      const page=document.querySelector('[data-app-shell-active-page="true"]')||document;
      for(const candidate of page.querySelectorAll('#prompt-textarea[contenteditable="true"],textarea#prompt-textarea,[data-composer-markdown][contenteditable="true"]')) {
        if(!visible(candidate))continue;
        const composer=candidate.closest('form')||candidate.closest('[data-composer-body]')||candidate.parentElement;
        const reasoning=composer?.querySelector('[data-composer-navigation-target="reasoning"]');
        if(!reasoning||!visible(reasoning))continue;
        editor=candidate;anchor=reasoning;
        layoutItem=inlineItem(reasoning,composer);
        layoutItem.after(controls);composer.before?.(banner);break;
      }
      if(open)position();
    }
    function accepts(url,revision,serial) {
      return valid()&&current()===url&&route===url&&epoch===revision&&sequence===serial;
    }
    function mount() {
      if(observer)return true;
      const target=document.documentElement;
      if(!target)return false;
      // Extension reloads can replace the isolated world while leaving its DOM.
      // Acquire one shared UI slot before removing only extension-owned nodes.
      target.setAttribute(ownerAttribute,ownerToken);ownsDOM=true;
      for(const stale of document.querySelectorAll('[data-chatgpt-goal-inline]'))stale.remove();
      (document.head||target).append(style);
      observer=new win.MutationObserver(()=>{
        if(!valid())return;
        const changed=syncRoute();attach();
        if(changed)void refresh();
      });
      observer.observe(target,{childList:true,subtree:true,attributes:true,
        attributeFilter:['hidden','inert','aria-hidden','data-app-shell-active-page','style','class']});
      return true;
    }
    function contextMatches(token) {
      if(!valid()||!binding||binding.token!==token)return false;
      syncRoute();
      return !!binding&&binding.token===token&&(current()===route||temporaryAllocation())&&
        (route===binding.origin||route===binding.allocated);
    }
    function validateResult(result,url) {
      if(result?.url&&policy.pageUrl(result.url)!==url)throw Error('目标任务响应不属于当前对话');
      if(result?.record&&policy.canonical(result.record.url)!==policy.canonical(url))throw Error('目标任务响应不属于当前对话');
    }
    function apply(result) {
      if(Number.isInteger(result.tabId)&&result.tabId>=0)ownTabId=result.tabId;
      record=result.record||null;
      composer=result.composer||null;
      if(composer) {
        const source=policy.pageUrl(composer.url);
        const bound=policy.canonical(composer.binding?.url);
        const matches=composer.phase==='bound'?bound===policy.canonical(route):source===route||
          (source===ROOT_URL&&!!policy.canonical(route)&&(composer.phase==='intent'||composer.phase==='armed'&&composer.requestCandidate));
        if(!matches)composer=null;
      }
      loaded=true;hydrate();
    }
    function scheduleBind() {
      if(!binding||binding.stopped||!binding.persisted||binding.inFlight||bindTimer!==null||!valid())return;
      if(Date.now()>=binding.deadline) {
        binding.observationExpired=true;render();return;
      }
      const token=binding.token;
      const age=Date.now()-(binding.deadline-BIND_WINDOW);
      const interval=age<30000?5000:age<300000?30000:300000;
      bindTimer=win.setTimeout(()=>{bindTimer=null;void pollBind(token);},Math.min(interval,binding.deadline-Date.now()));
    }
    function resumeBinding() {
      if(composer?.phase!=='intent') {if(binding?.persisted)stopBinding();return;}
      if(!binding||binding.id!==composer.id) {
        stopBinding();
        const origin=policy.pageUrl(composer.url);
        binding={id:composer.id,origin,allocated:origin===ROOT_URL&&policy.canonical(route)?route:'',
          token:bindGeneration,persisted:true,inFlight:false,stopped:false,
          deadline:Number(composer.intent?.eventAt??composer.eventAt)+BIND_WINDOW};
      } else binding.persisted=true;
      if(!Number.isFinite(binding.deadline)||binding.deadline<=BIND_WINDOW) {
        binding.observationExpired=true;render();return;
      }
      scheduleBind();
    }
    function deferAllocation(result) {
      if(!binding||binding.origin!==ROOT_URL||route!==ROOT_URL||result?.composer?.id!==binding.id)return false;
      const allocated=policy.canonical(result.url)||policy.canonical(result.composer.binding?.url);
      if(!allocated||binding.allocated&&binding.allocated!==allocated)return false;
      // The worker can confirm a new chat before this page observes its route.
      // Keep polling within the original deadline; never paint that chat here.
      binding.allocated=allocated;binding.inFlight=false;scheduleBind();return true;
    }
    async function pollBind(token) {
      if(!contextMatches(token))return;
      if(temporaryAllocation()){scheduleBind();return;}
      if(Date.now()>=binding.deadline){scheduleBind();return;}
      binding.inFlight=true;
      const url=route,id=binding.id;
      try {
        const result=await request({type:'CHATGPT_GOAL_INLINE',action:'bind',armId:id,url});
        if(!contextMatches(token))return;
        if(!result?.ok)throw Object.assign(Error(result?.error||result?.reason||'目标消息仍在等待确认'),{confirmationRefused:result?.refused===true});
        // Re-read the real page URL in contextMatches before accepting a result.
        if(deferAllocation(result))return;
        if(result?.url&&![url,route].includes(policy.pageUrl(result.url)))throw Error('目标确认信息不属于当前对话');
        if(result.pending===true) {
          if(result.composer&&result.composer.id!==id)throw Error('目标任务意图已发生变化');
          binding.inFlight=false;scheduleBind();return;
        }
        validateResult({...result,url:route},route);
        if(!result.record||result.composer?.phase!=='bound'||result.composer.id!==id)throw Error('目标消息尚未获得确认');
        apply(result);
        if(!record||composer?.phase!=='bound')throw Error('Goal message confirmation belongs to another chat');
        stopBinding();error='';failedBinding=null;render();
      } catch(cause) {
        if(!contextMatches(token))return;
        binding.inFlight=false;
        if(cause?.confirmationRefused===true)bindingFailure('Goal: '+String(cause?.message||cause));
        else {error='';scheduleBind();}
        render();
      }
    }
    async function refresh() {
      if(!valid()||!mount())return;
      syncRoute();attach();
      if(temporaryAllocation()){render();return;}
      if(!route){loaded=true;render();return;}
      // A slow read must be allowed to hydrate the UI. Storage notices from
      // other tabs otherwise keep invalidating it and leave Loading Goal forever.
      if(busy||loading){pendingRefresh=true;return;}
      const url=route,revision=epoch,serial=++sequence;
      loading=true;render();
      try {
        const result=await request({type:'CHATGPT_GOAL_INLINE',action:'get',url});
        if(!accepts(url,revision,serial))return;
        if(!result?.ok)throw Error(result?.error||result?.reason||'无法加载目标任务');
        if(deferAllocation(result)){render();return;}
        validateResult(result,url);
        const keepError=!!binding?.stopped||failedBinding&&error===failedBinding.message;
        apply(result);
        const adopted=failedBinding&&(!binding||binding.id===failedBinding.id)&&composer?.phase==='bound'&&
          composer.id===failedBinding.id&&record?.id===failedBinding.id;
        if(adopted&&error===failedBinding.message){error='';failedBinding=null;}
        else if(!keepError)error='';
        resumeBinding();render();
      } catch(cause) {
        if(!accepts(url,revision,serial))return;
        loaded=false;error='Goal: '+String(cause?.message||cause);
      } finally {
        if(accepts(url,revision,serial)) {
          loading=false;render();
          if(pendingRefresh){pendingRefresh=false;void refresh();}
        }
      }
    }
    async function act(action) {
      if(!valid())return;
      if(syncRoute()){void refresh();return;}
      if(!route||!loaded||busy)return;
      // Hidden/disabled actions fence stale events as well as duplicate clicks.
      if(buttons[action]&&(buttons[action].disabled||buttons[action].hidden))return;
      if(!buttons[action]&&!['arm','disarm'].includes(action))return;
      let input={};
      if(action==='arm') {
        if(active()||armed()||record?.operation||record?.phase==='blocked')return;
        try {
          input=policy.composerSettings({rules:fields.rules.value,
            maxContinuations:Number(fields.maxContinuations.value),maxMinutes:Number(fields.maxMinutes.value)});
        } catch(cause){error=String(cause?.message||cause);render();return;}
      }
      if(action==='restore'){if(record||composer?.phase!=='intent'&&!restorableArmed())return;input={armId:composer.id};stopBinding();}
      if((action==='stop'||action==='resume')&&record?.id)input={goalId:record.id};
      if(action==='disarm') {
        if(!composer?.id)return;
        input={armId:composer.id};
        stopBinding();
      }
      const url=route,revision=epoch,serial=++sequence;
      let settleArm,acknowledgedId=null;
      const arm=action==='arm'?{token:null,actionAt:Date.now(),promise:new Promise(resolve=>{settleArm=resolve;})}:null;
      if(arm){arming=arm;input={...input,armActionAt:arm.actionAt};}
      // A trusted native send captured during Arm may follow the same initial
      // allocation while the worker's acknowledgement is still in flight.
      const currentAction=()=>accepts(url,revision,serial)||arm?.token!=null&&contextMatches(arm.token);
      // A user action supersedes a read-only background snapshot. The sequence
      // above rejects its late reply; only the worker validates the mutation.
      loading=false;busy=true;error='';failedBinding=null;render();
      try {
        const result=await request({type:'CHATGPT_GOAL_INLINE',action,url,...input});
        if(!currentAction())return;
        validateResult(result,url);
        if(!result?.ok)throw Error(result?.error||result?.reason||'目标任务操作尚未获得确认');
        if(arm) {
          if(typeof result.composer?.id!=='string'||!result.composer.id||result.composer.phase!=='armed'||policy.pageUrl(result.composer.url)!==url)
            throw Error('目标任务启用状态尚未获得确认');
          acknowledgedId=result.composer.id;
        }
        if(arm?.token!=null) {
          binding.id=acknowledgedId;composer=result.composer;record=result.record||null;loaded=true;hydrate();
        } else {apply(result);resumeBinding();}
      } catch(cause) {
        if(!currentAction())return;
        acknowledgedId=null;error='Goal: '+String(cause?.message||cause);
        if(controls.isConnected)show(true,false);
      } finally {
        if(currentAction()) {
          // The captured send owns this same busy interval until its intent is
          // saved. An intervening GET must not overwrite the exact Arm ACK.
          if(!(acknowledgedId&&arm?.token!=null)) {
            busy=false;render();
            if(pendingRefresh){pendingRefresh=false;void refresh();}
          }
        }
        if(arm){if(arming===arm)arming=null;settleArm(acknowledgedId);}
      }
    }
    async function manualIntent({text,baselineKey,eventAt,linkTargets}) {
      if(!valid())return {ok:false};
      if(syncRoute()){void refresh();return {ok:false};}
      const arm=busy?arming:null;
      if(!route||!loaded||busy&&!arm||arm?.token!=null||!arm&&composer?.phase!=='armed'||
          typeof text!=='string'||!text.trim()||typeof baselineKey!=='string'||!Number.isFinite(eventAt))return {ok:false};
      const url=route;
      let id=arm?null:composer.id;
      // Copy only the already captured trusted payload. Never re-read the
      // composer after waiting for an Arm acknowledgement or a route change.
      if(Array.isArray(linkTargets))linkTargets=linkTargets.slice();
      stopBinding();
      binding={id,origin:url,allocated:'',token:bindGeneration,persisted:false,inFlight:false,stopped:false,deadline:eventAt+BIND_WINDOW};
      const token=binding.token;
      if(arm) {
        arm.token=token;
        id=await arm.promise;
        if(!id||!contextMatches(token)||composer?.id!==id||composer.phase!=='armed') {
          if(contextMatches(token))stopBinding();
          return {ok:false};
        }
      }
      busy=true;loading=false;error='';failedBinding=null;sequence++;render();
      try {
        const result=await request({type:'CHATGPT_GOAL_INLINE',action:'intent',armId:id,url,text,baselineKey,eventAt,linkTargets});
        if(!contextMatches(token))return {ok:false};
        if(result?.url&&![url,route].includes(policy.pageUrl(result.url)))throw Error('目标任务意图不属于当前对话');
        if(!result?.ok)throw Error(result?.error||result?.reason||'目标任务意图未能保存');
        if(result.composer?.id!==id||result.composer.phase!=='intent')throw Error('目标任务意图尚未获得确认');
        // A persisted intent may follow a new chat from / to its allocated URL.
        composer=result.composer;record=null;loaded=true;hydrate();resumeBinding();
        return {ok:true};
      } catch(cause) {
        if(contextMatches(token)) {
          bindingFailure('Goal: '+String(cause?.message||cause));
        }
        return {ok:false};
      } finally {
        if(contextMatches(token)) {
          busy=false;render();
          if(pendingRefresh){pendingRefresh=false;void refresh();}
        }
      }
    }
    listen(toggle,'click',event=>{
      if(!consent(event,toggle))return;
      if(syncRoute()){void refresh();return;}
      if(toggle.disabled)return;
      // A click after a failed read retries that read only. Unknown state is
      // never permission to arm, disarm or stop an existing Goal.
      if(!loaded){void refresh();return;}
      void act((active()&&!record.stopRequested)||record?.resumeRequested?'stop':armed()?'disarm':resumableStopped()||resumableUnknown()?'resume':'arm');
    });
    listen(details,'click',()=>{if(syncRoute()||!loaded)void refresh();show(!open);});
    listen(close,'click',()=>show(false));
    for(const target of [controls,panel]) {
      for(const type of ['click','pointerdown','mousedown','input','change','keyup','keypress'])listen(target,type,event=>event.stopPropagation());
      listen(target,'keydown',event=>{
        event.stopPropagation();
        if(event.key==='Escape'){event.preventDefault();show(false);}
      });
    }
    listen(document,'keydown',event=>{if(open&&event.key==='Escape'){event.preventDefault();event.stopPropagation();show(false);}});
    listen(document,'pointerdown',event=>{if(open&&!panel.contains(event.target)&&!controls.contains(event.target)&&!banner.contains(event.target)){open=false;panel.hidden=true;render();}});
    listen(win,'resize',position);
    listen(win,'scroll',position,true);
    listen(win,'popstate',()=>void refresh());
    // document_start may run before <html> exists. Readiness events defer all
    // mounting and observation; dispose removes them even before initialization.
    const ready=()=>{if(!observer&&document.documentElement)void refresh();};
    listen(document,'DOMContentLoaded',ready);
    listen(document,'readystatechange',ready);
    const unsubscribe=subscribe(keys=>{
      // Tab-local composer updates must not make every open chat read Goal.
      // Before tab identity is hydrated, retain conservative reconciliation.
      if(Array.isArray(keys)&&ownTabId!==null&&!keys.some(key=>key==='chatgpt-goal-composer:'+ownTabId||
          key==='chatgpt-goal:'+policy.canonical(current())))return;
      void refresh();
    });
    void refresh();
    function dispose() {
      if(disposed)return;
      updateElapsed();elapsedSince=null;
      if(elapsedTimer!=null)win.clearInterval?.(elapsedTimer);
      disposed=true;epoch++;sequence++;
      observer?.disconnect();
      stopBinding();
      if(typeof unsubscribe==='function')unsubscribe();
      for(const cleanup of cleanups)cleanup();
      controls.remove();banner.remove();panel.remove();style.remove();
      if(document.documentElement?.getAttribute(ownerAttribute)===ownerToken)document.documentElement.removeAttribute(ownerAttribute);
    }
    return Object.freeze({refresh,dispose,manualIntent});
  }
  const api=Object.freeze({create});
  root.ChatGPTGoalInline=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
