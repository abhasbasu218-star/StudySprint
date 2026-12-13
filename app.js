/* StudySprint app logic. All records and preferences stay in this browser. */
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const STORAGE_KEY = "studysprint.sessions.v1";
  const SETTINGS_KEY = "studysprint.settings.v1";
  const COLORS = ["#9874ff","#38c9ed","#ed83d8","#49d9ac","#ffbd68","#6d91ff","#f07891","#a8d96d","#d5a0ff","#58c6b8"];
  const SUBJECT_ICONS = {Mathematics:"∑",Science:"⚛",English:"A",Bengali:"অ",History:"◷",Geography:"◎",Computer:"⌘",Physics:"ϟ",Chemistry:"⚗",Biology:"❀",Other:"✦"};
  let sessions = loadSessions();
  let settings = loadSettings();
  let chart = null;
  let trendChart = null;
  let qrScanner = null;
  let lastScan = "";
  let reminderTimeout = null;
  let deleteTarget = null;
  let toastTimer = null;
  let timerInterval = null;
  let timerRemaining = 25 * 60;
  let timerDuration = 25 * 60;
  let selectedTimerMode = 25;
  let timerRunning = false;

  function loadSessions() {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(data) ? data.filter(x => x && typeof x.id === "string" && isValidStoredSession(x)) : [];
    } catch { return []; }
  }
  function isValidStoredSession(s) {
    return typeof s.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s.date) &&
      typeof s.subject === "string" && Number.isInteger(Number(s.minutes)) && Number(s.minutes) > 0 &&
      Number(s.minutes) <= 1440 && Number(s.confidence) >= 1 && Number(s.confidence) <= 5;
  }
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      return {goal: Number.isFinite(Number(s.goal)) && Number(s.goal) >= 1 && Number(s.goal) <= 168 ? Number(s.goal) : 10,
        theme: s.theme === "light" ? "light" : "dark", examName: s.examName || "", examDate: s.examDate || ""};
    } catch { return {goal:10,theme:"dark",examName:"",examDate:""}; }
  }
  function saveSessions() { localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions)); window.StudySprintCloud?.syncSessions?.(sessions); }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); window.StudySprintCloud?.syncSettings?.(settings); }
  function localDate(d = new Date()) {
    const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");
    return `${y}-${m}-${day}`;
  }
  function parseDate(str) { const [y,m,d]=str.split("-").map(Number); return new Date(y,m-1,d,12,0,0,0); }
  function dateDiff(from,to) { return Math.round((parseDate(to)-parseDate(from))/86400000); }
  function last7Start() { const d=new Date(); d.setDate(d.getDate()-6); return localDate(d); }
  function inLast7(s) { return s.date >= last7Start() && s.date <= localDate(); }
  function formatDate(str) { return parseDate(str).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"}); }
  function minutesText(mins) { const h=Math.floor(mins/60),m=mins%60; return h ? `${h}h ${m ? `${m}m` : ""}`.trim() : `${m} min`; }
  function hoursText(mins) { return (mins/60).toFixed(1); }
  function escapeHTML(value) { return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function showToast(message) {
    const el=$("toast"); el.textContent=message; el.classList.add("show");
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.classList.remove("show"),2600);
  }
  function applyTheme() {
    document.documentElement.dataset.theme=settings.theme;
    $("theme-toggle").textContent=settings.theme==="dark"?"☼":"☾";
    $("theme-toggle").setAttribute("aria-label",settings.theme==="dark"?"Switch to light theme":"Switch to dark theme");
    const meta=document.querySelector('meta[name="theme-color"]'); if(meta)meta.content=settings.theme==="dark"?"#090d25":"#edf1ff";
    if(chart) renderChart(); if(trendChart) renderTrendChart();
  }
  function navigate(view) {
    document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===`view-${view}`));
    document.querySelectorAll(".nav-link").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
    const titles={dashboard:["Good to see you, learner ✦","Here’s how your learning is progressing."],add:["Make today count","Log a focused session and keep moving forward."],history:["Your study history","Every session is a step in your learning journey."],goals:["Goals & insights","Small improvements add up to meaningful progress."],timer:["Time to focus","One task. One session. No distractions."]};
    $("page-title").textContent=titles[view][0]; $("page-subtitle").textContent=titles[view][1];
    if(view==="history") renderHistory(); if(view==="goals") renderGoals(); if(view==="account") initAccount();
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function subjectStats(list) {
    const map={};
    list.forEach(s=>{if(!map[s.subject])map[s.subject]={minutes:0,confidence:0,count:0,last:null};const x=map[s.subject];x.minutes+=Number(s.minutes);x.confidence+=Number(s.confidence);x.count++;if(!x.last||s.date>x.last)x.last=s.date;});
    Object.keys(map).forEach(k=>map[k].average=map[k].confidence/map[k].count);
    return map;
  }
  function getStreak() {
    const days=new Set(sessions.map(s=>s.date)); let cursor=parseDate(localDate()),count=0;
    if(!days.has(localDate())) cursor.setDate(cursor.getDate()-1);
    while(days.has(localDate(cursor))){count++;cursor.setDate(cursor.getDate()-1);}
    return count;
  }
  function getAlerts(weekMinutes) {
    const alerts=[]; const stats=subjectStats(sessions); const today=localDate();
    const todayMinutes=sessions.filter(s=>s.date===today).reduce((n,s)=>n+Number(s.minutes),0);
    const streak=getStreak();
    Object.entries(stats).forEach(([subject,x])=>{const gap=dateDiff(x.last,today);if(gap>=3)alerts.push({type:"warning",icon:"↻",title:`Revise ${subject}`,html:`You have not revisited <strong>${escapeHTML(subject)}</strong> for ${gap} days. Try a short retrieval-practice session.`});});
    const weak=Object.entries(stats).sort((a,b)=>a[1].average-b[1].average)[0];
    if(weak&&weak[1].average<3.2)alerts.push({type:"warning",icon:"◎",title:`Build confidence in ${weak[0]}`,html:`Your confidence average is <strong>${weak[1].average.toFixed(1)}/5</strong>. Break the topic into one small revision goal.`});
    const remaining=Math.max(0,settings.goal*60-weekMinutes);
    if(remaining>0)alerts.push({type:"warning",icon:"◷",title:"Weekly target nudge",html:`You are <strong>${minutesText(remaining)}</strong> away from your weekly target. Plan a realistic session.`});
    else alerts.push({type:"good",icon:"✦",title:"Weekly target reached",html:"You have reached your <strong>weekly study target</strong>. Protect your recovery time too."});
    if(todayMinutes===0)alerts.push({type:"info",icon:"☀",title:"A fresh start",html:"No session logged today yet. Even <strong>15 focused minutes</strong> can build momentum."});
    else if(todayMinutes>=60)alerts.push({type:"good",icon:"✓",title:"Today's progress",html:`You have logged <strong>${minutesText(todayMinutes)}</strong> today. Nice consistency.`});
    if(streak>=3)alerts.push({type:"good",icon:"🔥",title:"Streak in motion",html:`You are on a <strong>${streak}-day streak</strong>. Keep the habit sustainable.`});
    return alerts.slice(0,7);
  }
  function renderDashboard() {
    const week=sessions.filter(inLast7),total=week.reduce((a,s)=>a+Number(s.minutes),0),stats=subjectStats(week),allStats=subjectStats(sessions);
    $("stat-hours").innerHTML=`${Math.floor(total/60)}<span>h</span> ${total%60}<span>m</span>`;
    $("stat-subjects").textContent=Object.keys(stats).length;
    const weak=Object.entries(allStats).sort((a,b)=>a[1].average-b[1].average)[0];
    $("stat-weakest").textContent=weak?weak[0]:"Not enough data";
    $("weakest-foot").textContent=weak?`Average confidence: ${weak[1].average.toFixed(1)} / 5`:"Add confidence ratings to see insights";
    $("stat-streak").innerHTML=`${getStreak()} <span>days</span>`;
    const percent=Math.min(100,Math.round(total/(settings.goal*60)*100)),remaining=Math.max(0,settings.goal*60-total);
    $("goal-percent").textContent=`${percent}%`; $("goal-hours").innerHTML=`${hoursText(total)} <span>/ ${settings.goal} hrs</span>`;
    $("goal-bar").style.width=`${percent}%`; $("goal-left").textContent=remaining?`${hoursText(remaining)} hours remaining`:"Goal completed!";
    $("goal-target").textContent=`${settings.goal}h target`;
    $("progress-ring").style.background=`conic-gradient(var(--purple) 0deg,var(--cyan) ${percent*3.6}deg,rgba(150,160,220,.14) ${percent*3.6}deg)`;
    const alerts=getAlerts(total); $("alert-count").textContent=alerts.length;
    $("alerts-list").innerHTML=alerts.map(a=>`<div class="alert-item ${a.type}"><span class="alert-symbol">${a.icon}</span><p><strong>${a.title||"Study insight"}</strong><br>${a.html}</p></div>`).join("");
    const recent=[...sessions].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt).slice(0,4);
    $("recent-list").innerHTML=recent.length?recent.map(s=>`<div class="recent-row"><span class="subject-icon">${SUBJECT_ICONS[s.subject]||"✦"}</span><div class="recent-main"><strong>${escapeHTML(s.subject)}${s.notes?` · ${escapeHTML(s.notes)}`:""}</strong><small>${formatDate(s.date)}</small></div><div class="recent-time">${minutesText(Number(s.minutes))}<small>★ ${s.confidence}/5</small></div></div>`).join(""):`<div class="empty-inline">No study sessions yet. Add your first session to get started.</div>`;
    renderChart(); renderTrendChart();
  }
  function renderChart() {
    if(!window.Chart)return;
    const canvas=$("subject-chart"),ctx=canvas.getContext("2d"),stats=subjectStats(sessions.filter(inLast7));
    const entries=Object.entries(stats).sort((a,b)=>b[1].minutes-a[1].minutes);
    $("chart-empty").style.display=entries.length?"none":"grid";
    $("chart-legend").innerHTML=entries.slice(0,6).map(([name,x],i)=>`<div class="legend-item"><i class="legend-dot" style="background:${COLORS[i%COLORS.length]}"></i><span class="legend-name">${escapeHTML(name)}</span><span class="legend-time">${hoursText(x.minutes)}h</span></div>`).join("");
    if(chart){chart.destroy();chart=null;}
    if(!entries.length)return;
    const light=settings.theme==="light";
    chart=new Chart(ctx,{type:"doughnut",data:{labels:entries.map(x=>x[0]),datasets:[{data:entries.map(x=>x[1].minutes),backgroundColor:entries.map((_,i)=>COLORS[i%COLORS.length]),borderColor:light?"rgba(255,255,255,.8)":"rgba(15,20,55,.8)",borderWidth:2,hoverOffset:6}]},options:{responsive:true,maintainAspectRatio:false,cutout:"68%",plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>` ${c.label}: ${minutesText(c.raw)}`}}}}});
  }
  function renderTrendChart(){
    const canvas=$("trend-chart");if(!canvas||!window.Chart)return;const labels=[],values=[];
    for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);const key=localDate(d);labels.push(d.toLocaleDateString(undefined,{weekday:"short"}));values.push(sessions.filter(s=>s.date===key).reduce((n,s)=>n+Number(s.minutes),0));}
    if(trendChart)trendChart.destroy();const ctx=canvas.getContext("2d");
    const grad=ctx.createLinearGradient(0,0,0,190);grad.addColorStop(0,"rgba(139,103,255,.35)");grad.addColorStop(1,"rgba(56,201,237,0)");
    trendChart=new Chart(ctx,{type:"line",data:{labels,datasets:[{label:"Minutes",data:values,borderColor:"#9b72ff",backgroundColor:grad,fill:true,tension:.42,borderWidth:3,pointRadius:3,pointHoverRadius:6,pointBackgroundColor:"#4bd6ee"}]},options:{responsive:true,maintainAspectRatio:false,animation:{duration:1100,easing:"easeOutQuart"},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>` ${minutesText(c.raw)}`}}},scales:{x:{grid:{display:false},ticks:{color:getComputedStyle(document.documentElement).getPropertyValue("--muted2")}},y:{beginAtZero:true,grid:{color:"rgba(160,170,220,.12)"},ticks:{color:getComputedStyle(document.documentElement).getPropertyValue("--muted2"),callback:v=>`${v}m`}}}}});
  }
  function initReveal(){const nodes=document.querySelectorAll(".panel,.stat-card,.form-card,.section-intro");nodes.forEach(n=>n.classList.add("reveal"));if(!("IntersectionObserver" in window)){nodes.forEach(n=>n.classList.add("is-visible"));return;}const io=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add("is-visible");io.unobserve(e.target);}}),{threshold:.08});nodes.forEach(n=>io.observe(n));}
  function safeNotify(title,body){if(Notification.permission==="granted")new Notification(title,{body,icon:"favicon.svg",tag:"studysprint-reminder"});}
  function setupAlerts(){const enabled=localStorage.getItem("studysprint.alerts.enabled")!=="false";const time=localStorage.getItem("studysprint.alerts.time")||"18:00";const el=$("alerts-enabled");if(el)el.checked=enabled;const tm=$("reminder-time");if(tm)tm.value=time;const ge=$("goal-alerts-enabled");if(ge)ge.checked=localStorage.getItem("studysprint.alerts.goals")!=="false";
    const btn=$("notification-toggle");if(btn)btn.addEventListener("click",async()=>{if(!("Notification" in window)){showToast("Notifications are not supported in this browser.");return;}const p=await Notification.requestPermission();showToast(p==="granted"?"Notifications enabled on this device.":"Notification permission was not granted.");});
    $("save-alert-settings")?.addEventListener("click",()=>{localStorage.setItem("studysprint.alerts.enabled",String($("alerts-enabled").checked));localStorage.setItem("studysprint.alerts.time",$("reminder-time").value||"18:00");localStorage.setItem("studysprint.alerts.goals",String($("goal-alerts-enabled").checked));$("alert-settings-message").textContent="Preferences saved on this device.";showToast("Alert preferences saved.");});
    if(enabled&&("Notification" in window)&&Notification.permission==="granted"){const [h,m]=time.split(":").map(Number);const now=new Date(),next=new Date();next.setHours(h,m,0,0);if(next<=now)next.setDate(next.getDate()+1);const delay=next-now;if(delay<86400000)reminderTimeout=setTimeout(()=>{if(!sessions.some(s=>s.date===localDate()))safeNotify("A little StudySprint nudge","You have not logged a study session today. Try 15 focused minutes.");},delay);}
  }
  let accountHandlersReady=false;
  function initAccount(){const u=window.StudySprintUser||{};const name=u.user_metadata?.username||u.email?.split("@")[0]||"StudySprint learner";if($("profile-name"))$("profile-name").textContent=name;if($("profile-email"))$("profile-email").textContent=u.email||"Signed-in account";if($("profile-avatar"))$("profile-avatar").textContent=name.charAt(0).toUpperCase();if($("profile-provider"))$("profile-provider").textContent=(u.app_metadata?.provider||"email").toUpperCase();
    if(accountHandlersReady)return;accountHandlersReady=true;
    $("password-form")?.addEventListener("submit",async e=>{e.preventDefault();const a=$("new-password").value,b=$("confirm-password").value,msg=$("password-message");msg.className="form-message";if(a.length<8){msg.textContent="Use at least 8 characters.";return;}if(a!==b){msg.textContent="The passwords do not match.";return;}const result=await window.StudySprintCloud?.updatePassword?.(a);if(result?.error){msg.textContent=result.error;return;}msg.textContent="Password updated successfully.";msg.classList.add("success");e.target.reset();});
  }
  async function initScanner(){const start=$("start-scanner"),stop=$("stop-scanner"),status=$("scanner-status");if(!start)return;
    function accept(decoded){lastScan=decoded;$("scan-result").textContent=decoded;$("copy-scan").disabled=false;$("open-scan").disabled=!/^https?:\/\//i.test(decoded);status.textContent="QR code scanned successfully.";stopCamera();}
    async function stopCamera(){try{if(qrScanner){await qrScanner.stop();await qrScanner.clear();qrScanner=null;}}catch{}start.disabled=false;stop.disabled=true;}
    start.addEventListener("click",async()=>{if(!window.Html5Qrcode){status.textContent="Scanner library did not load. Check your internet connection.";return;}try{start.disabled=true;qrScanner=new Html5Qrcode("qr-reader");await qrScanner.start({facingMode:"environment"},{fps:10,qrbox:{width:230,height:230}},accept,()=>{});stop.disabled=false;status.textContent="Camera active. Point it at a QR code.";}catch(err){start.disabled=false;status.textContent="Could not start camera. Allow camera permission and use HTTPS.";}});
    stop.addEventListener("click",stopCamera);$("copy-scan").addEventListener("click",()=>{if(lastScan)navigator.clipboard?.writeText(lastScan).then(()=>showToast("Scan result copied."));});$("open-scan").addEventListener("click",()=>{if(/^https?:\/\//i.test(lastScan))window.open(lastScan,"_blank","noopener,noreferrer");});
    $("qr-file").addEventListener("change",async e=>{const f=e.target.files?.[0];if(!f)return;try{if(!qrScanner)qrScanner=new Html5Qrcode("qr-reader");const decoded=await qrScanner.scanFile(f,true);accept(decoded);}catch{status.textContent="No readable QR code found in that image.";}e.target.value="";});
  }
  function initAndroidQr(){const host=$("install-qr");if(!host||!window.QRCode)return;const url=window.STUDYSPRINT_ANDROID_APK_URL||"";if(!url){host.innerHTML="<span>QR</span>";return;}host.innerHTML="";new QRCode(host,{text:url,width:95,height:95,colorDark:"#111827",colorLight:"#ffffff",correctLevel:QRCode.CorrectLevel.H});$("install-qr-caption").textContent="Scan to download the Android APK.";$("android-download-state").textContent="Android installer link is ready.";}
  function updateSubjectFilter() {
    const select=$("filter-subject"),current=select.value,subjects=[...new Set(sessions.map(s=>s.subject))].sort();
    select.innerHTML='<option value="">All subjects</option>'+subjects.map(s=>`<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join("");
    if(subjects.includes(current))select.value=current;
  }
  function filteredSessions() {
    const q=$("history-search").value.trim().toLowerCase(),sub=$("filter-subject").value,from=$("filter-from").value,to=$("filter-to").value;
    return [...sessions].filter(s=>(!q||s.subject.toLowerCase().includes(q)||(s.notes||"").toLowerCase().includes(q))&&(!sub||s.subject===sub)&&(!from||s.date>=from)&&(!to||s.date<=to)).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt);
  }
  function confidenceStars(n){return `<span class="confidence" aria-label="Confidence ${n} out of 5">${"★".repeat(n)}<span style="opacity:.22">${"★".repeat(5-n)}</span></span>`;}
  function renderHistory() {
    updateSubjectFilter(); const list=filteredSessions(); $("history-empty").hidden=list.length!==0;
    $("history-count").textContent=`Showing ${list.length} of ${sessions.length} saved session${sessions.length===1?"":"s"}.`;
    $("history-body").innerHTML=list.map(s=>`<tr><td>${formatDate(s.date)}</td><td><strong>${escapeHTML(s.subject)}</strong>${s.notes?`<br><small>${escapeHTML(s.notes)}</small>`:""}</td><td>${minutesText(Number(s.minutes))}</td><td>${confidenceStars(Number(s.confidence))}</td><td><div class="row-actions"><button class="row-action" data-edit="${s.id}">Edit</button><button class="row-action delete" data-delete="${s.id}">Delete</button></div></td></tr>`).join("");
    $("mobile-history").innerHTML=list.map(s=>`<article class="history-card"><div class="history-card-top"><strong>${escapeHTML(s.subject)}</strong><small>${formatDate(s.date)}</small></div>${s.notes?`<small>${escapeHTML(s.notes)}</small>`:""}<div class="history-card-bottom"><span>${minutesText(Number(s.minutes))}</span>${confidenceStars(Number(s.confidence))}</div><div class="row-actions"><button class="row-action" data-edit="${s.id}">Edit session</button><button class="row-action delete" data-delete="${s.id}">Delete</button></div></article>`).join("");
  }
  function resetForm() {
    $("session-form").reset();$("edit-id").value="";$("study-date").value=localDate();$("entry-heading").textContent="Add a study session";$("save-session").innerHTML='Save study session <span>↗</span>';$("cancel-edit").hidden=true;$("form-message").textContent="";$("form-message").className="form-message";
  }
  function editSession(id) {
    const s=sessions.find(x=>x.id===id);if(!s)return;
    navigate("add");$("edit-id").value=s.id;$("study-date").value=s.date;$("study-subject").value=s.subject;$("study-minutes").value=s.minutes;$("study-confidence").value=String(s.confidence);$("study-notes").value=s.notes||"";
    $("entry-heading").textContent="Edit study session";$("save-session").textContent="Update session";$("cancel-edit").hidden=false;
  }
  function requestDelete(id) {deleteTarget=id;$("delete-modal").hidden=false;}
  function saveSession(event) {
    event.preventDefault();const id=$("edit-id").value,date=$("study-date").value,subject=$("study-subject").value,minutes=Number($("study-minutes").value),confidence=Number($("study-confidence").value),notes=$("study-notes").value.trim();
    const msg=$("form-message");msg.className="form-message";msg.textContent="";
    if(!date||!subject||!$("study-minutes").value||!$("study-confidence").value){msg.textContent="Please complete all required fields.";return;}
    const parsed=new Date(`${date}T12:00:00`);if(Number.isNaN(parsed.getTime())||localDate(parsed)!==date){msg.textContent="Please enter a valid calendar date.";return;}
    if(date>localDate()){msg.textContent="A study session date cannot be in the future.";return;}
    if(!Number.isInteger(minutes)||minutes<1||minutes>1440){msg.textContent="Minutes must be a whole number from 1 to 1440.";return;}
    if(!Number.isInteger(confidence)||confidence<1||confidence>5){msg.textContent="Confidence must be a rating from 1 to 5.";return;}
    const old=sessions.find(s=>s.id===id);
    const record={id:id||`${Date.now()}-${Math.random().toString(36).slice(2,8)}`,date,subject,minutes,confidence,notes,createdAt:old?old.createdAt:Date.now()};
    if(old)sessions=sessions.map(s=>s.id===id?record:s);else sessions.push(record);
    saveSessions();resetForm();renderAll();navigate("dashboard");showToast(old?"Study session updated.":"Study session saved.");
  }
  function renderGoals() {
    $("goal-input").value=settings.goal;$("streak-large").innerHTML=`${getStreak()} <small>days</small>`;
    $("streak-message").textContent=getStreak()?`You’ve studied on ${getStreak()} consecutive days. Keep the rhythm going!`:"Log a session today to start your streak.";
    const days=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"],today=new Date(),dow=today.getDay(),start=new Date(today);start.setDate(today.getDate()-6);
    $("week-dots").innerHTML=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);const ds=localDate(d),done=sessions.some(s=>s.date===ds);return `<div class="day-dot ${done?"done":""}"><i>${done?"✓":d.getDate()}</i>${days[d.getDay()]}</div>`;}).join("");
    const stats=subjectStats(sessions);const entries=Object.entries(stats).sort((a,b)=>a[1].average-b[1].average);
    $("confidence-list").innerHTML=entries.length?entries.map(([name,x])=>`<div class="confidence-row"><span>${escapeHTML(name)}</span><div class="confidence-track"><div class="confidence-fill" style="width:${x.average/5*100}%"></div></div><strong>${x.average.toFixed(1)}</strong></div>`).join(""):'<div class="empty-inline">Add study sessions to compare confidence by subject.</div>';
    renderCoach();
    $("exam-name").value=settings.examName;$("exam-date").value=settings.examDate;renderExam();
  }
  function renderCoach() {
    const stats=subjectStats(sessions),entries=Object.entries(stats).sort((a,b)=>a[1].average-b[1].average);
    let message="Start by logging a few study sessions. Your study coach will use your own records to suggest a useful next step.";
    if(entries.length){const [name,x]=entries[0];if(x.average<3)message=`Your lowest average confidence is in ${name} (${x.average.toFixed(1)}/5). Try a 25-minute revision session, then explain the topic in your own words.`;else{const least=Object.entries(stats).sort((a,b)=>a[1].minutes-b[1].minutes)[0];message=`Your confidence looks encouraging. ${least[0]} has received the least total study time. Consider giving it your next focused session.`;}}
    const week=sessions.filter(inLast7).reduce((a,s)=>a+s.minutes,0),left=Math.max(0,settings.goal*60-week);
    if(left>0&&entries.length)message+=` You have ${minutesText(left)} left to reach this week’s goal.`;
    $("coach-message").textContent=message;
  }
  function renderExam() {
    const box=$("exam-countdown");if(!settings.examDate){box.textContent="No exam date set yet.";return;}
    const diff=dateDiff(localDate(),settings.examDate),name=settings.examName||"Your exam";
    if(diff<0)box.textContent=`${name} was ${Math.abs(diff)} day${Math.abs(diff)===1?"":"s"} ago. Update the date when you know your next exam.`;
    else if(diff===0)box.textContent=`${name} is today. Take a breath — you’ve prepared for this!`;
    else box.textContent=`${diff} day${diff===1?"":"s"} until ${name}. One focused session at a time.`;
  }
  function renderAll() {renderDashboard();if($("view-history").classList.contains("active"))renderHistory();if($("view-goals").classList.contains("active"))renderGoals();}
  function setTimerMode(minutes) {
    selectedTimerMode=minutes;timerDuration=minutes*60;timerRemaining=timerDuration;stopTimer();
    document.querySelectorAll(".mode-button").forEach(b=>b.classList.toggle("active",Number(b.dataset.minutes)===minutes));
    $("timer-status").textContent="READY TO FOCUS";updateTimerDisplay();
  }
  function updateTimerDisplay() {
    const m=Math.floor(timerRemaining/60),s=timerRemaining%60;$("timer-display").textContent=`${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;
    const pct=timerDuration?((timerDuration-timerRemaining)/timerDuration):0;$("timer-circle").style.background=`conic-gradient(var(--purple) 0deg,var(--cyan) ${pct*360}deg,rgba(150,160,220,.13) ${pct*360}deg)`;
  }
  function stopTimer(){if(timerInterval)clearInterval(timerInterval);timerInterval=null;timerRunning=false;$("timer-start").textContent="Start focus";}
  function startTimer() {
    if(timerRunning){stopTimer();$("timer-status").textContent="PAUSED";return;}
    if(timerRemaining<=0)timerRemaining=timerDuration;
    timerRunning=true;$("timer-start").textContent="Pause";$("timer-status").textContent="FOCUS IN PROGRESS";
    timerInterval=setInterval(()=>{timerRemaining--;updateTimerDisplay();if(timerRemaining<=0){stopTimer();$("timer-status").textContent="COMPLETE";if(selectedTimerMode===25)$("finish-modal").hidden=false;else showToast("Break complete. Ready for another focus session?");}},1000);
  }
  function saveTimerSession() {
    const subject=$("timer-subject").value;
    sessions.push({id:`${Date.now()}-${Math.random().toString(36).slice(2,8)}`,date:localDate(),subject,minutes:25,confidence:3,notes:"Focus timer session",createdAt:Date.now()});
    saveSessions();$("finish-modal").hidden=true;renderAll();showToast("25-minute focus session saved!");
  }
  function init() {
    applyTheme();$("today-label").textContent=new Date().toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"});
    $("study-date").value=localDate();
    document.querySelectorAll(".nav-link").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
    $("account-chip")?.addEventListener("click",()=>navigate("account"));
    document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.go)));
    $("theme-toggle").addEventListener("click",()=>{settings.theme=settings.theme==="dark"?"light":"dark";saveSettings();applyTheme();});
    $("session-form").addEventListener("submit",saveSession);$("cancel-edit").addEventListener("click",resetForm);
    ["history-search","filter-subject","filter-from","filter-to"].forEach(id=>$(id).addEventListener(id==="history-search"?"input":"change",renderHistory));
    $("clear-filters").addEventListener("click",()=>{$("history-search").value="";$("filter-subject").value="";$("filter-from").value="";$("filter-to").value="";renderHistory();});
    document.addEventListener("click",e=>{const edit=e.target.closest("[data-edit]"),del=e.target.closest("[data-delete]");if(edit)editSession(edit.dataset.edit);if(del)requestDelete(del.dataset.delete);});
    $("keep-session").addEventListener("click",()=>{$("delete-modal").hidden=true;deleteTarget=null;});
    $("confirm-delete").addEventListener("click",()=>{if(deleteTarget){sessions=sessions.filter(s=>s.id!==deleteTarget);saveSessions();renderAll();showToast("Study session deleted.");}deleteTarget=null;$("delete-modal").hidden=true;});
    $("goal-form").addEventListener("submit",e=>{e.preventDefault();const n=Number($("goal-input").value);if(!Number.isFinite(n)||n<1||n>168){$("goal-message").textContent="Choose a goal from 1 to 168 hours.";return;}settings.goal=n;saveSettings();$("goal-message").textContent="Weekly goal saved!";$("goal-message").className="form-message success";renderAll();showToast("Weekly goal updated.");});
    $("refresh-coach").addEventListener("click",()=>{renderCoach();showToast("Study suggestion refreshed.");});
    $("exam-form").addEventListener("submit",e=>{e.preventDefault();const date=$("exam-date").value;if(date&&Number.isNaN(parseDate(date).getTime())){showToast("Please enter a valid exam date.");return;}settings.examName=$("exam-name").value.trim();settings.examDate=date;saveSettings();renderExam();showToast("Exam countdown saved.");});
    document.querySelectorAll(".mode-button").forEach(b=>b.addEventListener("click",()=>setTimerMode(Number(b.dataset.minutes))));
    $("timer-start").addEventListener("click",startTimer);$("timer-reset").addEventListener("click",()=>{stopTimer();timerRemaining=timerDuration;$("timer-status").textContent="READY TO FOCUS";updateTimerDisplay();});
    $("skip-save").addEventListener("click",()=>{$("finish-modal").hidden=true;showToast("Great work. Remember to take a break!");});
    $("save-timer-session").addEventListener("click",saveTimerSession);
    renderAll();renderHistory();renderGoals();updateTimerDisplay();initReveal();setupAlerts();initAccount();initScanner();initAndroidQr();
  }
  init();
})();