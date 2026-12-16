'use strict';
let journal = null;
let cursor = 0, generation = 0, loading = false;
let chatId=null,scopeError=null,scopeOperations=new Set();
try {chatId=ChatGPTJournalReader.chatScope(location.search);}catch(error){scopeError=error.message;}
const inScope=(entry,operations=scopeOperations)=>!chatId||ChatGPTJournalReader.matchesChat(entry,chatId)||operations.has(entry.operationId);
if(chatId) {
  document.querySelector('h1').textContent='对话活动日志：'+chatId;
  document.getElementById('export').textContent='下载当前对话日志（JSON）';
}
if(scopeError){document.getElementById('status').textContent=scopeError;document.getElementById('export').disabled=true;}
const labels = {
  'tab.snapshot':'启动时的标签页状态', 'watcher.unavailable':'无法监控（标签页已休眠或不可访问）', 'attachment.status':'附件状态',
  'draft.restore_deferred':'草稿已保存；为确保安全，暂缓恢复', 'reasoning.selected':'已设置推理强度：极高',
  'send.authorized':'已核对自动发送的准确文本',
  'recovery.stop_intent':'已准备停止卡住的等待', 'recovery.stop_result':'停止等待的结果', 'recovery.stop_refused':'停止等待操作已取消',
  'journal.started': '日志开始', 'extension.started': '扩展已启动',
  'watcher.started': '已开始监控对话', 'page.changed': '已打开另一个对话',
  'error.detected': '检测到错误', 'retry.planned': '已安排自动重试',
  'retry.send_intent': '已准备发送自动重试消息', 'retry.clicked': '已点击发送',
  'retry.confirmed': '自动重试消息已确认发送', 'retry.cancelled': '自动重试已取消',
  'retry.failed': '自动重试已停止', 'retry.blocked': '已达到限制 / 自动重试被禁止',
  'retry.manual_reset': '手动发送后已重置计数', 'draft.saved': '草稿已保存',
  'draft.restored': '草稿已恢复', 'draft.restore_failed': '恢复草稿失败',
  'request.started': '检测到发送请求', 'request.completed': '请求已完成', 'request.failed': '网络错误',
  'handoff.navigating': '已为新对话保存历史记录', 'handoff.preparing': '正在准备新对话',
  'handoff.sending': '已准备发送历史记录', 'handoff.clicked': '已点击发送历史记录',
  'handoff.sent': '历史记录迁移已确认', 'handoff.failed': '历史记录迁移已停止',
  'handoff.imported': '上一次迁移（已保存状态）', 'notification.requested': '已请求显示通知',
  'notification.result': '通知显示结果', 'response.complete': '回复已完成',
  'tab.updated': '标签页状态已变化', 'tab.closed': '标签页已关闭'
};
function render(entries) {
  const root = document.getElementById('events');
  for (const entry of entries) {
    const article = document.createElement('article'); const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `#${entry.sequence} · ${new Date(entry.recordedAt).toLocaleString()} · ${labels[entry.kind] || entry.kind} · ${entry.title || 'ChatGPT'}`;
    if (/failed|blocked/.test(entry.kind)) summary.className = 'error';
    details.append(summary);
    const ids = document.createElement('p');
    for (const [label,url,id] of [['Чат',entry.sourceUrl,entry.sourceChatId],['Новый чат',entry.targetUrl,entry.targetChatId]]) {
      if (!id) continue;
      const link = document.createElement('a'); link.textContent = `${label}: ${id}`; link.href = `https://chatgpt.com/c/${encodeURIComponent(id)}`; link.target = '_blank'; link.rel = 'noopener'; ids.append(link, document.createElement('br'));
    }
    details.append(ids);
    // Untrusted page text is always textContent, never HTML.
    const pre = document.createElement('pre'); pre.textContent = JSON.stringify(entry, null, 2); details.append(pre);
    article.append(details); root.append(article);
  }
}
async function loadMore() {
  if(!journal||loading)return;
  const own=generation,query=document.getElementById('filter').value.trim().toLowerCase();
  const entries=[];let position=cursor,invalid=0;
  loading=true;document.getElementById('more').disabled=true;
  try {
    while(position>0&&entries.length<200) {
      const first=Math.max(1,position-24);
      const items=await ChatGPTJournalReader.readAvailable(chrome.storage.local,first,position);
      if(own!==generation)return;
      for(const {expectedSequence,event:entry} of items.reverse()) {
        position=expectedSequence-1;
        if(!entry||entry.sequence!==expectedSequence){invalid++;continue;}
        if(inScope(entry)&&(!query||JSON.stringify(entry).toLowerCase().includes(query)))entries.push(entry);
        if(entries.length===200)break;
      }
    }
    cursor=position;render(entries);
    document.getElementById('more').hidden=cursor===0;
    const start=journal.meta?.startedAt;
    document.getElementById('status').textContent=`当前显示事件：${journal.meta?.sequence||0} · 日志开始时间：${start?new Date(start).toLocaleString():'—'}${cursor?' · 还有更早的事件':''}${invalid?`\n⚠️ 跳过缺失或损坏的记录：${invalid} 条。`:''}\n日志开始记录之前的自动重试无法显示。`;
  } catch(error) {document.getElementById('status').textContent=`读取日志失败：${error.message}`;}
  finally {loading=false;document.getElementById('more').disabled=false;if(own!==generation&&journal)void loadMore();}
}
async function refresh() {
  if(scopeError)return;
  const own=++generation;
  try {
    const result=await ChatGPTJournalReader.snapshot(chrome.storage.local);
    if(own!==generation)return;
    const operations=chatId?await ChatGPTJournalReader.operationsForChat(chrome.storage.local,result.meta.sequence,chatId):new Set();
    if(own!==generation)return;
    scopeOperations=operations;
    journal=result;cursor=result.meta?.sequence||0;document.getElementById('events').replaceChildren();
    void loadMore();
  }
  catch(error) { document.getElementById('status').textContent = `读取日志失败：${error.message}`; }
}
document.getElementById('refresh').addEventListener('click', refresh);
document.getElementById('filter').addEventListener('input', () => { if(!journal){void refresh();return;} generation++;cursor=journal?.meta?.sequence||0;document.getElementById('events').replaceChildren();void loadMore(); });
document.getElementById('more').addEventListener('click', loadMore);
document.getElementById('export').addEventListener('click', async () => {
  if(scopeError)return;
  const button=document.getElementById('export');button.disabled=true;
  try {
    const snapshot=await ChatGPTJournalReader.snapshot(chrome.storage.local),head=snapshot.meta?.sequence||0;
    const operations=chatId?await ChatGPTJournalReader.operationsForChat(chrome.storage.local,head,chatId):new Set();
    const parts=[JSON.stringify({...ChatGPTJournalReader.scopedSnapshot(snapshot,chatId),storage:globalThis.ChatGPTStorage?.status()||null}).slice(0,-1)+',"events":['];
    const missing=[],damaged=[];let emitted=0;
    for(let first=1;first<=head;first+=25) {
      const entries=await ChatGPTJournalReader.readAvailable(chrome.storage.local,first,Math.min(head,first+24));
      for(const {expectedSequence,event} of entries) {
        if(event===undefined) {
          const last=missing.at(-1);
          if(last&&last[1]===expectedSequence-1)last[1]=expectedSequence;else missing.push([expectedSequence,expectedSequence]);
        } else if(!event||event.sequence!==expectedSequence)damaged.push(chatId?{expectedSequence}:{expectedSequence,value:event});
        else if(inScope(event,operations)){parts.push(emitted?',':'',JSON.stringify(event));emitted++;}
      }
      document.getElementById('status').textContent=`正在准备导出：${Math.min(head,first+24)} / ${head}`;
    }
    const integrity={coverage:chatId?'scoped-events-with-global-journal-gap-check':'full-journal',complete:missing.length===0&&damaged.length===0,missingRanges:missing,damagedRecords:damaged};
    parts.push('],"integrity":',JSON.stringify(integrity),'}');
    const url=URL.createObjectURL(new Blob(parts,{type:'application/json;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=`chatgpt-journal-${chatId?chatId+'-':''}${new Date().toISOString().replace(/[:.]/g,'-')}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
    document.getElementById('status').textContent=integrity.complete?`日志导出完成：${emitted} 条事件。`:`⚠️ 日志导出不完整：已保存 ${emitted} 条事件；缺失和损坏记录详见 integrity 字段。`;
  } catch(error) {document.getElementById('status').textContent=`导出日志失败：${error.message}`;}
  finally {button.disabled=false;}
});
void refresh();
