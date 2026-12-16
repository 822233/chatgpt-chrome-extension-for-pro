'use strict';

const button = document.getElementById('test');
const status = document.getElementById('status');
const displayReason=value=>typeof value==='string'?({"Восстановление запроса завершилось ошибкой":"请求恢复失败","Модель ответила точным маркером GOAL_BLOCKED":"模型返回了 GOAL_BLOCKED 阻塞标记","Отправка отменена: Нет сохранённого разрешения на эту автоматическую отправку":"自动发送已取消：缺少已保存的发送授权","Не удалось дождаться готовности нового чата":"等待新对话就绪超时","Кнопка нового чата недоступна":"新建对话按钮不可用","Исходный чат или запрос изменился; переход отменён":"源对话或请求发生变化，已取消迁移","В исходном чате идёт генерация; переход отменён":"源对话仍在生成，已取消迁移","Неподтверждённая отправка пережила перезапуск; автоматический повтор запрещён":"重启后仍无法确认上一次发送结果，已禁止自动重试","Не удалось подтвердить отправку":"无法确认消息是否已发送","Чат изменился":"对话已发生变化","Вкладка Goal закрыта":"目标任务所在标签页已关闭","Используйте Goal рядом с полем нового сообщения":"请在新消息输入框旁启用目标任务","Goal ещё ожидает первое сообщение":"目标任务仍在等待首条消息","Goal доступен только в сохранённом чате ChatGPT":"目标任务只能在已保存的 ChatGPT 对话中使用","Вкладка Goal не подтверждена":"未能确认目标任务所在的标签页","Goal доступен только на странице чата ChatGPT":"目标任务只能在 ChatGPT 对话页面使用","Предыдущая отправка не подтверждена; для нового Goal используйте другой чат в другой вкладке или вручную разберите журнал":"上一次发送尚未得到确认；如需启动新目标，请改用另一个标签页中的对话，或先手动检查活动日志","Для этого чата уже запущена цель. Сначала остановите её":"此对话已经启动目标任务，请先停止现有任务","Предыдущая ручная цель ещё активна; сначала явно выключите Goal":"上一个手动目标仍处于活动状态，请先明确关闭目标任务","Ручная отправка Goal уже ожидает подтверждения; сначала явно выключите Goal":"手动发送的目标任务仍在等待确认，请先明确关闭目标任务","Ручная отправка Goal не относится к свежему включению":"手动发送与本次新启用的目标任务不匹配","Ручная цель должна содержать точный текст до 10000 символов":"手动目标必须包含准确文本，且不超过 10000 个字符","Исходное сообщение Goal относится к другому чату":"目标任务的原始消息属于另一个对话","Автоматическое продолжение не подтверждено":"自动续接尚未得到确认","Лимит продолжений исчерпан":"已达到自动续接次数上限","Сохранённая цель не найдена":"未找到已保存的目标任务","Вкладка перешла в другой чат":"当前标签页已切换到另一个对话","Обработчик Goal недоступен во вкладке":"当前标签页中的目标任务处理器不可用","Время Goal истекло":"目标任务已超过时间限制","Остановлено пользователем":"已由用户停止","Goal изменил чат или операцию":"目标任务对应的对话或操作已发生变化"})[value]||value:value;

button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = '正在发送提示音和桌面通知…';
  try {
    const result = await chrome.runtime.sendMessage({ type: 'TEST_BOTH' });
    if (!result?.ok) throw new Error(result?.error || '未知错误');
    status.textContent = '提示音和桌面通知已触发。';
  } catch (error) {
    status.textContent = `测试失败：${error.message}`;
  } finally {
    button.disabled = false;
  }
});


document.getElementById('handoff').addEventListener('click', async () => {
  const result = await chrome.runtime.sendMessage({ type: 'CHATGPT_HANDOFF_DOWNLOAD' });
  if (!result?.ok) { status.textContent = '当前标签页没有可下载的对话迁移记录。'; return; }
  const text = result.text + (result.draft ? `\n\n--- 未发送的草稿 ---\n${result.draft}` : '');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'chat-handoff-recovery.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
});

document.getElementById('journal').addEventListener('click', () => {
  chrome.tabs.create({url:chrome.runtime.getURL('journal.html')});
});

const titleRecovery=document.getElementById('title-recovery');
const recoverTitle=document.getElementById('recover-title');
let recoveryInfo=null;
chrome.runtime.sendMessage({type:'CHATGPT_HANDOFF_TITLE_INFO'}).then(info=>{
  if(!info?.ok||!info.available)return;
  recoveryInfo=info;
  document.getElementById('desired-title').textContent=info.desiredTitle;
  titleRecovery.hidden=false;
}).catch(()=>{});
recoverTitle.addEventListener('click',async()=>{
  if(!recoveryInfo||recoverTitle.disabled)return;
  recoverTitle.disabled=true;
  status.textContent='正在恢复对话标题…';
  try {
    const result=await chrome.runtime.sendMessage({type:'CHATGPT_HANDOFF_RENAME_RECOVER',
      operationId:recoveryInfo.operationId,tabId:recoveryInfo.tabId,targetUrl:recoveryInfo.targetUrl,desiredTitle:recoveryInfo.desiredTitle});
    if(!result?.ok||result.skipped||result.available===false)throw new Error('已保存的标题信息已不可用');
    status.textContent='对话标题已恢复。';
    titleRecovery.hidden=true;
  } catch(error) {
    status.textContent=`无法恢复对话标题：${error.message}`;
  }
});


const goalUi={
  text:document.getElementById('goal-text'),
  followups:document.getElementById('goal-followups'),
  rules:document.getElementById('goal-rules'),
  max:document.getElementById('goal-max'),
  minutes:document.getElementById('goal-minutes'),
  status:document.getElementById('goal-status'),
  start:document.getElementById('goal-start'),
  pause:document.getElementById('goal-pause'),
  resume:document.getElementById('goal-resume'),
  stop:document.getElementById('goal-stop')
};
let goalBusy=false;
let goalRecord=null;
let goalBinding=null;
const goalPhases={
  preparing:'正在准备消息',sending:'正在发送消息',
  clicked:'正在确认消息',waiting:'等待继续',
  recovering:'正在从错误中恢复',handoff:'正在迁移到新对话',
  paused:'已暂停',completed:'已完成',
  blocked:'需要处理',stopped:'已停止',moved:'已迁移到新对话'
};
function showGoal(record) {
  goalRecord=record;
  const active=!!record&&!['completed','blocked','stopped','moved'].includes(record.phase);
  const editable=!active&&!goalBusy;
  for(const field of [goalUi.text,goalUi.rules,goalUi.max,goalUi.minutes])field.disabled=!editable;
  // Confirmed additions are read-only context, not part of the editable original objective.
  const supplements=Array.isArray(record?.supplements)?record.supplements.filter(item=>typeof item?.userText==='string'):[];
  goalUi.followups.hidden=supplements.length===0;
  goalUi.followups.textContent=supplements.map((item,index)=>'补充说明 '+(index+1)+'：\n'+item.userText).join('\n\n');
  if(record) {
    goalUi.text.value=record.goal;
    goalUi.rules.value=record.rules||'';
    goalUi.max.value=String(record.maxContinuations);
    goalUi.minutes.value=String(record.maxMinutes);
    const parts=[goalPhases[record.phase]||record.phase,
      record.continuations+' / '+record.maxContinuations+' 次续接',
      '截止时间：'+new Date(record.deadlineAt).toLocaleString()];
    if(record.operation&&['stopped','blocked'].includes(record.phase))parts.push('上一条自动消息尚未确认发送结果。请先检查活动日志；如需重新开始，请在另一个对话中启动目标任务。');
    if(record.phase==='blocked')parts.push('重新启动前，请先检查活动日志。');
    goalUi.status.textContent=parts.join(' · ');
  } else goalUi.status.textContent='填写目标内容后即可启动。';
  goalUi.start.disabled=!editable||!goalBinding||!!record?.operation||record?.phase==='blocked';
  goalUi.pause.disabled=goalBusy||!active||!goalBinding||record.phase==='paused'||record.phase==='handoff';
  goalUi.resume.disabled=goalBusy||(record?.phase!=='paused'&&!(record?.phase==='blocked'&&['Восстановление запроса завершилось ошибкой','Модель ответила точным маркером GOAL_BLOCKED'].includes(record.reason)))||!!record?.operation||!goalBinding;
  goalUi.stop.disabled=goalBusy||(!active&&record?.phase!=='blocked')||!goalBinding;
}
async function goalAction(action) {
  if(goalBusy)return;
  goalBusy=true;
  for(const key of ['start','pause','resume','stop'])goalUi[key].disabled=true;
  goalUi.status.textContent='正在保存…';
  try {
    if(!goalBinding)throw Error('请在要执行目标任务的 ChatGPT 对话中打开扩展。');
    const result=await chrome.runtime.sendMessage({type:'CHATGPT_GOAL_CONTROL',action,
      expectedTabId:goalBinding.tabId,expectedUrl:goalBinding.url,
      ...(action==='start'?{goal:goalUi.text.value,rules:goalUi.rules.value,
        maxContinuations:Number(goalUi.max.value),maxMinutes:Number(goalUi.minutes.value)}:{})});
    if(!result?.ok)throw Error('无法更新目标任务。');
    goalBusy=false;
    showGoal(result.record);
  }catch(error){
    goalBusy=false;
    showGoal(goalRecord);
    goalUi.status.textContent='目标任务：'+displayReason(String(error?.message||error));
  }
}
for(const action of ['start','pause','resume','stop'])
  goalUi[action].addEventListener('click',()=>void goalAction(action));
chrome.runtime.sendMessage({type:'CHATGPT_GOAL_CONTROL',action:'get'}).then(result=>{
  if(!result?.ok)throw Error('请打开一个 ChatGPT 对话来管理目标任务。');
  if(typeof result.tabId!=='number'||!result.url)throw Error('找不到当前活动的 ChatGPT 对话。');
  goalBinding={tabId:result.tabId,url:result.url};
  showGoal(result.record);
}).catch(error=>{goalUi.status.textContent='目标任务：'+displayReason(String(error?.message||error));});

const retryForm=document.getElementById('retry-form');
const retryInput=document.getElementById('retry-message');
const retrySave=document.getElementById('retry-save');
const retryStatus=document.getElementById('retry-status');
const {RETRY_MESSAGE_KEY,retryMessage}=ChatGPTGoalPolicy;

chrome.storage.local.get(RETRY_MESSAGE_KEY).then(settings=>{
  retryInput.value=retryMessage(settings[RETRY_MESSAGE_KEY]);
  retryInput.disabled=false;
  retrySave.disabled=false;
}).catch(()=>{retryStatus.textContent='无法读取重试消息。';});

retryForm.addEventListener('submit',async event=>{
  event.preventDefault();
  retrySave.disabled=true;
  try {
    const value=retryMessage(retryInput.value);
    await chrome.storage.local.set({[RETRY_MESSAGE_KEY]:value});
    retryInput.value=value;
    retryStatus.textContent='已保存。';
  } catch {
    retryStatus.textContent='保存失败，请重试。';
  } finally {
    retrySave.disabled=false;
  }
});
