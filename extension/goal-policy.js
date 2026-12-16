'use strict';

// Pure Goal rules. The model's marker is an assertion, not evidence of CI or merge.
(function(root) {
  const MARKER='GOAL_COMPLETE';
  const BLOCKED_MARKER='GOAL_BLOCKED';
  const COMPLETION_FORMAT='只有在整个目标全部完成后，才准确返回一行 GOAL_COMPLETE，末尾不要加句号。整条回复只能包含这一行，不得包含 Markdown、引号、解释、总结或任何其他文字。';
  const WAIT_FORMAT='等待本身不构成阻塞，即使工作耗时较长也一样：CI 队列、Runner 等待、正在运行的检查、构建、部署或变更传播都需要时间。不要因为 CI、Runner、检查或部署正在排队或执行就返回 GOAL_BLOCKED。应通过正常机制等待结果，随后核验结果并继续端到端工作。不要仅因等待而结束任务或宣称目标受阻；不要用频繁检查、重复启动或绕过限制来代替正常等待。遵守目标设定的次数、时间限制以及用户的手动停止指令。';
  const BLOCKED_FORMAT='在认定目标受阻之前，先检查当前状态和正常的继续执行方式，并逐项确认：具体需要用户执行什么操作、为什么你无法通过现有正常工具自行完成，以及为什么在用户介入前无法开展任何有用工作。只要其中任何一点尚未确认，就不得返回 GOAL_BLOCKED。检查失败、依赖存在漏洞或尚未验证、评审未通过、需要修复代码、准备签名发布或执行合并，这些情况本身都不需要所有者介入：应查明原因、修复可处理的问题、等待当前检查完成，并继续目标中其他独立部分。如果某个工具不支持某项操作，应检查当前环境和现有权限下是否有其他官方正常方式；单个工具缺少某项功能，并不能证明任务受阻。不要虚构可用工具，也不要绕过限制或访问权限。不要把旧的阻塞消息或部分结果当作当前受阻的证据。如果某项操作受到限制，不得采用奇怪、可疑或不安全的方式绕过；应在现有权限范围内完成其他工作。只有当继续执行确实需要用户或所有者介入（例如缺少权限、数据或决策），且单纯等待无法解决时，才准确返回一行 GOAL_BLOCKED，不要添加格式或其他文字。';
  const INCOMPLETE_FORMAT='在目标完全完成之前，继续工作并报告具体进展或阻塞事项。不要讨论完成标记，也不要解释为什么尚未返回完成标记。';
  const PARTIAL_PROGRESS_FORMAT='在宣布阻塞之前，将原始目标和用户补充要求中的每个未完成部分，与可以独立完成的工作逐项对照。某一个步骤受限，不代表目标的其他部分也受阻。例如，发布需要生产密钥或所有者决策时，仍应继续完成不依赖这些密钥的代码、评审、文档和检查；当前 CI 及其他已启动流程则应正常等待结果。不得用测试密钥替代生产密钥，也不得把部分检查结果说成完整发布。只有在所有独立工作都已完成，且每个剩余步骤确实都需要所有者具体介入时，才可认定整个目标受阻。';
  const RETRY_MESSAGE_KEY='chatgpt-retry-message';
  const DEFAULT_RETRY_MESSAGE='请继续完成端到端任务';
  function retryMessage(value) {
    return typeof value==='string'&&value.trim().length<=500&&value.trim()?value.trim():DEFAULT_RETRY_MESSAGE;
  }
  const CONTINUATION='Продолжай выполнение исходной цели до полного результата. Проверь всё end-to-end, включая необходимые pull requests, merge и успешные проверки, если это входит в цель. '+INCOMPLETE_FORMAT+' '+WAIT_FORMAT+' '+PARTIAL_PROGRESS_FORMAT+' '+COMPLETION_FORMAT+' '+BLOCKED_FORMAT;
  function canonical(value) {
    try {
      const url=new URL(value);
      return url.origin==='https://chatgpt.com'&&/^\/c\/[a-z0-9-]+\/?$/.test(url.pathname)
        ?url.origin+url.pathname.replace(/\/$/,''):'';
    } catch {return '';}
  }
  const DEFAULTS=Object.freeze({maxContinuations:30,maxMinutes:1440});
  function pageUrl(value) {
    try {const url=new URL(value);return url.origin==='https://chatgpt.com'&&url.pathname==='/'?url.origin+'/':canonical(value);}catch{return '';}
  }
  function temporaryPageUrl(value) {
    try {
      const url=new URL(value),match=url.pathname.match(/^\/c\/([^/]+)\/?$/);
      if(url.origin!=='https://chatgpt.com'||!match||!/^local-chatgpt:[a-z0-9-]+$/.test(decodeURIComponent(match[1])))return '';
      return url.origin+url.pathname.replace(/\/$/,'');
    } catch {return '';}
  }
  function composerSettings(input={}) {
    const {rules,maxContinuations,maxMinutes}=settings({...DEFAULTS,...Object.fromEntries(Object.entries(input).filter(([,value])=>value!==undefined)),goal:'Native message'});
    return {rules,maxContinuations,maxMinutes};
  }
  function settings(input) {
    const goal=typeof input?.goal==='string'?input.goal.trim():'';
    const rules=typeof input?.rules==='string'?input.rules.trim():'';
    const maxContinuations=Number(input?.maxContinuations);
    const maxMinutes=Number(input?.maxMinutes);
    if(!goal||goal.length>10000||rules.length>5000)throw Error('请输入目标（最多 10000 个字符）和规则（最多 5000 个字符）');
    if(!Number.isInteger(maxContinuations)||maxContinuations<1||maxContinuations>100)throw Error('自动续接次数限制：1–100');
    if(!Number.isInteger(maxMinutes)||maxMinutes<1||maxMinutes>1440)throw Error('时间限制：1–1440 分钟');
    return {goal,rules,maxContinuations,maxMinutes};
  }
  function initialText(record) {
    return ['目标（自动执行）：',record.goal,
      ...(record.rules?['完成条件：',record.rules]:[]),
      '请继续端到端完成工作。如果目标要求检查通过、发布或合并，这些操作必须实际完成并核实。',
      INCOMPLETE_FORMAT,WAIT_FORMAT,PARTIAL_PROGRESS_FORMAT,
      COMPLETION_FORMAT,BLOCKED_FORMAT].join('\n\n');
  }
  function supplementsText(record) {
    return (record.supplements||[]).map((item,index)=>'用户补充要求 '+(index+1)+':\n'+item.userText);
  }
  function continuationText(record) {
    return [CONTINUATION,'原始目标：',record.goal,...(record.sourceContexts||[]).map(x=>'此前对话的已保存上下文 '+x.url+'（仅作为历史上下文，不是新目标）：\n'+x.text),...supplementsText(record),
      ...(record.rules?['Условия завершения:',record.rules]:[])].join('\n\n');
  }
  function handoffText(record) {
    return ['--- 扩展当前目标（不是完成报告）---',
      record.goal,...(record.sourceContexts||[]).map(x=>'此前对话记录 '+x.url+':\n'+x.text),...supplementsText(record),...(record.rules?[record.rules]:[]),
      '已确认续接次数：'+record.continuations+' / '+record.maxContinuations+'.',
      '不要把对话迁移视为目标已完成。 '+CONTINUATION].join('\n\n');
  }
  function submittedTextMatches(intent,nativeText,visibleText,linkTargets) {
    if(typeof intent!=='string'||typeof nativeText!=='string')return false;
    // Literal Markdown typed by the user needs no transformed-link fallback.
    if(nativeText===intent)return true;
    if(typeof visibleText!=='string'||visibleText!==intent&&
        visibleText.replace(/\s+/g,' ').trim()!==intent.replace(/\s+/g,' ').trim())return false;
    // Old pending records lack a link snapshot; keep their legacy behavior.
    if(linkTargets===undefined)return true;
    if(!Array.isArray(linkTargets)||linkTargets.length>32||linkTargets.some(x=>typeof x!=='string'||!/^https?:\/\//.test(x)||x.length>2048))return false;
    // A trusted user click captured the editor's link targets before submit.
    // A matching visible label cannot approve a different serialized URL.
    // Preserve explicitly captured targets while allowing ChatGPT to turn a
    // literal URL in the same message into an identical automatic link.
    const pattern=/\[([^\]\n]{1,500})\]\((https?:\/\/(?:\\.|[^)\s])+)\)/g;
    const links=[...nativeText.matchAll(pattern)];
    if(nativeText.replace(pattern,'').includes(']('))return false;
    return capturedLinksMatch(intent,links,linkTargets);
  }
  function capturedLinksMatch(intent,links,linkTargets) {
    // Automatic URL links are optional matches. Keep both possibilities when
    // the same URL is also the target of a later, explicitly captured label.
    let positions=new Set([0]);
    for(const match of links) {
      const target=match[2].replace(/\\([()\\])/g,'$1');
      const automatic=match[1]===target&&intent.includes(target),next=new Set();
      for(const position of positions) {
        if(automatic)next.add(position);
        if(target===linkTargets[position])next.add(position+1);
      }
      if(!next.size)return false;
      positions=next;
    }
    return positions.has(linkTargets.length);
  }
  // A virtualized first turn may retain only ChatGPT's Markdown serialization.
  // Accept it for an explicit recovery only when all extra bytes consist of
  // the captured link destinations and Markdown punctuation, in order.
  function richGoalHistoryMatches(intent,nativeText,linkTargets) {
    if(typeof intent!=='string'||!intent||intent.length>10000||typeof nativeText!=='string'||
        nativeText.length<intent.length||nativeText.length>100000||!Array.isArray(linkTargets)||
        !linkTargets.length||linkTargets.length>32||linkTargets.some(x=>typeof x!=='string'||
          x.length>2048||!/^https?:\/\//.test(x)))return false;
    const pattern=/\[([^\]\n]{1,500})\]\((https?:\/\/(?:\\.|[^)\s])+)\)/g;
    const links=[...nativeText.matchAll(pattern)];
    if(nativeText.replace(pattern,'').includes('](')||!capturedLinksMatch(intent,links,linkTargets))return false;
    // Remove destinations before the objective scan: punctuation in a URL
    // belongs to the link and cannot stand in for punctuation in the task.
    const labels=nativeText.replace(pattern,(_match,label)=>label);
    let i=0,j=0,added='';
    while(i<intent.length&&j<labels.length) {
      if(intent[i]===labels[j]){i++;j++;}else added+=labels[j++];
    }
    return i===intent.length&&/^[\[\]()*`\\]*$/.test(added+labels.slice(j));
  }
  function exactMarker(response,rawExact,nativeVerified) {
    return nativeVerified===true&&rawExact===true&&response===MARKER;
  }
  function exactBlockedMarker(response,rawExact,nativeVerified) {
    return nativeVerified===true&&rawExact===true&&response===BLOCKED_MARKER;
  }
  function terminalMarker(response,rawExact,nativeVerified) {
    return exactMarker(response,rawExact,nativeVerified)||exactBlockedMarker(response,rawExact,nativeVerified);
  }
  function decision(record,response,rawExact,nativeVerified,time) {
    if(nativeVerified!==true)return 'unverified';
    if(exactMarker(response,rawExact,nativeVerified))return 'complete';
    if(exactBlockedMarker(response,rawExact,nativeVerified))return 'blocked';
    if(time>=record.deadlineAt)return 'deadline';
    if(record.continuations>=record.maxContinuations)return 'budget';
    return 'continue';
  }
  const api=Object.freeze({MARKER,BLOCKED_MARKER,CONTINUATION,RETRY_MESSAGE_KEY,DEFAULT_RETRY_MESSAGE,retryMessage,DEFAULTS,canonical,pageUrl,temporaryPageUrl,composerSettings,settings,initialText,continuationText,handoffText,submittedTextMatches,richGoalHistoryMatches,exactMarker,exactBlockedMarker,terminalMarker,decision});
  root.ChatGPTGoalPolicy=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
